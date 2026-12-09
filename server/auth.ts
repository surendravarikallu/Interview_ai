import type { Express, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { storage } from "./storage";
import type { User } from "@shared/schema";
import {
  cacheDel,
  cacheGetJson,
  cacheSetJson,
  publishCacheEvent,
  subscribeCacheEvent,
} from "./redis";

// JWT secret - should be in environment variable
// JWT secret - must be in environment variable
const envSecret = process.env.JWT_SECRET?.trim();
if (!envSecret || envSecret === "your-secret-key-change-in-production" || envSecret.length < 32) {
  throw new Error("FATAL: JWT_SECRET environment variable is required, must be at least 32 characters, and cannot be default placeholder.");
}
export const JWT_SECRET = envSecret;
const JWT_EXPIRES_IN = "7d"; // 7 days

// Extend Express Request to include user
declare global {
  namespace Express {
    interface Request {
      userId?: string;
      user?: any;
      userRole?: string;
    }
  }
}

// Auth schemas
export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  firstName: z.string().min(1),
  lastName: z.string().optional(),
});

export const loginSchema = z.object({
  identifier: z.string().optional(),
  email: z.string().optional(),
  password: z.string().min(1),
});

// Generate JWT token (include role)
export function generateToken(userId: string, email: string, role?: string): string {
  return jwt.sign(
    { userId, email, role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

// Verify JWT token
export function verifyToken(token: string): { userId: string; email: string; role?: string } | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; email: string; role?: string };
    return decoded;
  } catch (error) {
    return null;
  }
}

// Hash password
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

import * as argon2 from "argon2";
import { scrypt, timingSafeEqual } from "crypto";
import { promisify } from "util";

const scryptAsync = promisify(scrypt);

// Compare password (supports Argon2, Bcrypt, and Scrypt for kitaghire shared credentials)
export async function comparePassword(password: string, hash: string): Promise<boolean> {
  if (!password || !hash) return false;

  // 1. Argon2id compare (Kitaghire unified standard)
  if (hash.startsWith("$argon2")) {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  // 2. Standard bcrypt compare
  if (hash.startsWith("$2a$") || hash.startsWith("$2b$") || hash.startsWith("$2y$")) {
    try {
      return await bcrypt.compare(password, hash);
    } catch {
      return false;
    }
  }

  // 3. Legacy Scrypt compare (hex.salt from College Portal)
  if (/^[0-9a-f]+\.[0-9a-f]+$/i.test(hash)) {
    try {
      const [hashed, salt] = hash.split(".");
      if (hashed && salt) {
        const hashedBuf = Buffer.from(hashed, "hex");
        const suppliedBuf = (await scryptAsync(password, salt, 64)) as Buffer;
        if (hashedBuf.length === suppliedBuf.length && timingSafeEqual(hashedBuf, suppliedBuf)) {
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  return false;
}

// Two-tier L1 (10s worker RAM) + L2 (90s Redis) user auth cache + Pub/Sub cross-worker eviction
const USER_AUTH_L1_TTL_MS = 10_000;
const USER_AUTH_REDIS_TTL_SEC = 90;
const USER_AUTH_CACHE_MAX = 2000;
const USER_EVICT_CHANNEL = "cache:user:evict";
const userAuthCache = new Map<string, { user: User; expiresAt: number }>();
const inflightUserFetches = new Map<string, Promise<User | undefined>>();

subscribeCacheEvent(USER_EVICT_CHANNEL, (payload: { userId?: string }) => {
  if (!payload?.userId) {
    userAuthCache.clear();
  } else {
    userAuthCache.delete(payload.userId);
  }
});

export function invalidateUserAuthCache(userId?: string): void {
  if (!userId) {
    userAuthCache.clear();
    void publishCacheEvent(USER_EVICT_CHANNEL, {});
    return;
  }
  userAuthCache.delete(userId);
  void cacheDel(`auth:user:${userId}`);
  void publishCacheEvent(USER_EVICT_CHANNEL, { userId });
}

function setL1User(userId: string, user: User): void {
  if (userAuthCache.size >= USER_AUTH_CACHE_MAX) {
    const oldestKey = userAuthCache.keys().next().value;
    if (oldestKey) userAuthCache.delete(oldestKey);
  }
  userAuthCache.set(userId, { user, expiresAt: Date.now() + USER_AUTH_L1_TTL_MS });
}

async function getUserCached(userId: string): Promise<User | undefined> {
  const now = Date.now();
  const cached = userAuthCache.get(userId);
  if (cached && cached.expiresAt > now) {
    return cached.user;
  }
  if (cached) {
    userAuthCache.delete(userId);
  }

  let pending = inflightUserFetches.get(userId);
  if (!pending) {
    pending = (async () => {
      const redisUser = await cacheGetJson<User>(`auth:user:${userId}`);
      if (redisUser && redisUser.id) {
        setL1User(userId, redisUser);
        return redisUser;
      }
      const dbUser = await storage.getUser(userId);
      if (dbUser) {
        setL1User(userId, dbUser);
        void cacheSetJson(`auth:user:${userId}`, dbUser, USER_AUTH_REDIS_TTL_SEC);
      }
      return dbUser;
    })().finally(() => {
      inflightUserFetches.delete(userId);
    });
    inflightUserFetches.set(userId, pending);
  }

  return await pending;
}

function isTransientDbError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as any;
  if (err.query) return true; // Drizzle wrapped SQL/pool error
  const code = String(err.code || err.cause?.code || "");
  if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "57P01", "53300", "08006", "08001"].includes(code)) {
    return true;
  }
  const msg = `${err.message || ""} ${err.cause?.message || ""}`.toLowerCase();
  return (
    msg.includes("connection terminated") ||
    msg.includes("timeout exceeded") ||
    msg.includes("too many clients") ||
    msg.includes("connection")
  );
}

// Authentication middleware
export const isAuthenticated: RequestHandler = async (req, res, next) => {
  try {
    // Get token from Authorization header or cookie
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : req.cookies?.token;

    if (!token) {
      return res.status(401).json({ message: "Unauthorized - No token provided" });
    }

    const decoded = verifyToken(token);
    if (!decoded) {
      return res.status(401).json({ message: "Unauthorized - Invalid token" });
    }

    // Get user from short-TTL cache / coalesced database query
    const user = await getUserCached(decoded.userId);
    if (!user) {
      return res.status(401).json({ message: "Unauthorized - User not found" });
    }

    // Attach user to request
    req.userId = decoded.userId;
    req.user = user;
    req.userRole = user.role || 'student';

    next();
  } catch (error) {
    if (isTransientDbError(error)) {
      console.error("Auth middleware transient DB error:", (error as any)?.message || error);
      res.setHeader("Retry-After", "2");
      return res.status(503).json({ message: "Server busy verifying session; please retry shortly." });
    }
    console.error("Auth middleware error:", error);
    return res.status(401).json({ message: "Unauthorized" });
  }
};

// Register endpoint handler
export async function registerHandler(req: any, res: any) {
  try {
    const body = registerSchema.parse(req.body);
    
    // Check if user already exists
    const existingUser = await storage.getUserByEmail(body.email);
    
    if (existingUser) {
      return res.status(400).json({ message: "User with this email already exists" });
    }

    // Hash password
    const hashedPassword = await hashPassword(body.password);

    // Create user
    const user = await storage.upsertUser({
      email: body.email,
      firstName: body.firstName,
      lastName: body.lastName || null,
      passwordHash: hashedPassword,
    } as any);

    // Generate token (include role)
    const token = generateToken(user.id, user.email!, user.role || 'student');

    // Set cookie
    res.cookie("token", token, {
      httpOnly: true,
      secure: req.secure || req.headers["x-forwarded-proto"] === "https",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    // Return sanitized user profile (JWT travels strictly in httpOnly cookie)
    res.json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: "Invalid input", errors: error.errors });
    }
    console.error("Registration error:", error);
    res.status(500).json({ message: "Failed to register user" });
  }
}

// Login endpoint handler
export async function loginHandler(req: any, res: any) {
  try {
    const body = loginSchema.parse(req.body);
    const identifier = (body.identifier || body.email || '').trim();
    if (!identifier) {
      return res.status(400).json({ message: "Email or Roll Number is required" });
    }
    const resolveEmailFromRoll = (value: string) => `${value}@students.local`;

    let user: User | undefined;
    
    // 1. Direct match on full identifier/email
    user = await storage.getUserByEmail(identifier);

    // 1b. Direct match by Roll Number
    if (!user) {
      user = await storage.getUserByRollNumber(identifier);
    }
    
    // 2. If not found and contains '@', try username prefix before '@'
    if (!user && identifier.includes("@")) {
      const usernamePrefix = identifier.split("@")[0].trim();
      if (usernamePrefix) {
        user = await storage.getUserByEmail(usernamePrefix);
        if (!user) {
          user = await storage.getUserByEmail(`${usernamePrefix}@interviewai.com`);
        }
        if (!user) {
          user = await storage.getUserByRollNumber(usernamePrefix);
        }
      }
    }

    // 3. If not found and doesn't contain '@', try common domain suffixes
    if (!user && !identifier.includes("@")) {
      user = await storage.getUserByEmail(`${identifier}@interviewai.com`);
      if (!user) {
        const sanitizedRoll = identifier.replace(/\s+/g, "");
        user = await storage.getUserByEmail(`${sanitizedRoll}@students.local`);
      }
    }

    // 4. Targeted fallback for sanitized roll number or prefix
    if (!user) {
      const sanitizedRoll = identifier.replace(/\s+/g, "");
      user = await storage.getUserByRollNumber(sanitizedRoll);
      if (!user && !identifier.includes("@")) {
        const prefix = identifier.split("@")[0].trim();
        user = await storage.getUserByRollNumber(prefix);
      }
    }

    if (!user) {
      // Mitigate user enumeration timing attack by performing dummy hash comparison
      await bcrypt.compare(body.password, "$2a$10$e8w6I3o5qU9f5hZ2sV8Q9e8w6I3o5qU9f5hZ2sV8Q9e8w6I3o5qU9");
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Check password
    const userWithPassword = user as any;
    if (!userWithPassword.passwordHash) {
      await bcrypt.compare(body.password, "$2a$10$e8w6I3o5qU9f5hZ2sV8Q9e8w6I3o5qU9f5hZ2sV8Q9e8w6I3o5qU9");
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isValidPassword = await comparePassword(body.password, userWithPassword.passwordHash);
    if (!isValidPassword) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Generate token (include role)
    const token = generateToken(user.id, user.email!, user.role || 'student');

    // Set cookie
    res.cookie("token", token, {
      httpOnly: true,
      secure: req.secure || req.headers["x-forwarded-proto"] === "https",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    // Return sanitized user profile (JWT travels strictly in httpOnly cookie)
    res.json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: "Invalid input", errors: error.errors });
    }
    console.error("Login error:", error);
    res.status(500).json({ message: "Failed to login" });
  }
}

// Logout endpoint handler
export async function logoutHandler(req: any, res: any) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : req.cookies?.token;
    const decoded = token ? verifyToken(token) : null;
    if (decoded?.userId) invalidateUserAuthCache(decoded.userId);
  } catch {}
  res.clearCookie("token", {
    httpOnly: true,
    secure: req.secure || req.headers["x-forwarded-proto"] === "https",
    sameSite: "lax",
  });
  res.json({ message: "Logged out successfully" });
}

// Role-based middleware
export const isAdmin: RequestHandler = async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  
  const role = req.userRole || req.user?.role;
  if (role !== 'admin') {
    return res.status(403).json({ message: "Forbidden - Admin access required" });
  }
  
  next();
};

export const isStudent: RequestHandler = async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  
  const role = req.userRole || req.user?.role;
  if (role !== 'student') {
    return res.status(403).json({ message: "Forbidden - Student access required" });
  }
  
  next();
};

export const hasRole = (roles: string[]): RequestHandler => {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    
    const role = req.userRole || req.user?.role;
    if (!roles.includes(role)) {
      return res.status(403).json({ 
        message: `Forbidden - Required role: ${roles.join(' or ')}` 
      });
    }
    
    next();
  };
};

