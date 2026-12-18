// Load environment variables FIRST - before any other imports
import "./load-env";

import express, { type Request, Response, NextFunction } from "express";
import cookieParser from "cookie-parser";
import compression from "compression";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { setupInterviewWebSocket } from "./websocket";
import { evaluationQueue } from "./evaluation-queue";
import { storage } from "./storage";
import { createFullInterviewWithQuestions } from "./questionGenerator";
import { startBackgroundCampusJobScanner, stopBackgroundCampusJobScanner } from "./careerOpsService";
import { db, pool } from "./db";
import { closeRedisConnections } from "./redis";
import { scheduledCampaigns } from "@shared/schema";
import { and, eq } from "drizzle-orm";

const app = express();
app.set("trust proxy", 1);
const httpServer = createServer(app);
httpServer.keepAliveTimeout = 65_000;
httpServer.headersTimeout = 66_000;

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '25mb' }));
app.use(express.urlencoded({ limit: '2mb', extended: true }));
app.use(cookieParser());

// Enable gzip compression for all responses
app.use(compression());

// Prevent Cloudflare Edge & browser caching of dynamic API responses
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
});

// Essential security headers + CSRF Origin / Fetch-Metadata guard for cookie mutations
const ALLOWED_ORIGIN_HOSTS = new Set<string>([
  "localhost",
  "127.0.0.1",
  "kitaghire.in",
  "skillnoxai.kitaghire.in",
  "www.kitaghire.in",
  ...((process.env.CORS_ORIGINS || "")
    .split(",")
    .map((raw) => {
      try {
        return new URL(raw.trim()).hostname.toLowerCase();
      } catch {
        return raw.trim().toLowerCase();
      }
    })
    .filter(Boolean)),
]);

function isTrustedOriginUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return ALLOWED_ORIGIN_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  // Enforce Origin/Referer/Fetch-Metadata on state-changing cookie-authenticated requests
  const method = req.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && req.path.startsWith("/api")) {
    const usesBearer = typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Bearer ");
    if (!usesBearer && req.cookies?.token) {
      const fetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
      if (fetchSite === "cross-site") {
        return res.status(403).json({ message: "Cross-site state mutation blocked by Fetch Metadata policy" });
      }
      const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
      const referer = typeof req.headers.referer === "string" ? req.headers.referer : undefined;
      if (origin && !isTrustedOriginUrl(origin)) {
        return res.status(403).json({ message: "Untrusted request Origin" });
      }
      if (!origin && referer && !isTrustedOriginUrl(referer)) {
        return res.status(403).json({ message: "Untrusted request Referer" });
      }
    }
  }
  next();
});


export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      log(`${req.method} ${path} ${res.statusCode} in ${duration}ms`);
    }
  });

  next();
});

(async () => {
  await registerRoutes(httpServer, app);
  const wss = setupInterviewWebSocket(httpServer);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";
    console.error(`[ErrorHandler] ${status}: ${message}`, err.stack || err);
    res.status(status).json({ message });
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5060 if not specified.
  // this serves both the API and the client.
  const port = parseInt(process.env.PORT || "5070", 10);
  httpServer.listen(port, () => {
    log(`serving on port ${port}`);
    if (typeof process.send === "function") {
      process.send("ready");
    }
  });

  let campaignWorkerInterval: NodeJS.Timeout;

  const startCampaignSchedulerWorker = () => {
    const CHECK_INTERVAL_MS = 30000;
    
    campaignWorkerInterval = setInterval(async () => {
      try {
        const now = new Date();
        const pendingCampaigns = await storage.getDueScheduledCampaigns(now);

        for (const campaign of pendingCampaigns) {
          const [claimedCampaign] = await db
            .update(scheduledCampaigns)
            .set({ status: 'active' })
            .where(and(eq(scheduledCampaigns.id, campaign.id), eq(scheduledCampaigns.status, 'pending')))
            .returning();
          if (!claimedCampaign) continue;

          log(`[CampaignScheduler] Executing campaign: ${claimedCampaign.title} (${claimedCampaign.id})`);

          try {
            const allUsers = await storage.getAllUsers();
            const targetUsers = allUsers.filter(u => {
              if (u.role !== 'student') return false;
              if (claimedCampaign.branch && u.department !== claimedCampaign.branch) return false;
              return true;
            });

            log(`[CampaignScheduler] Targeting ${targetUsers.length} students for branch: ${claimedCampaign.branch || 'All'}`);

            for (const student of targetUsers) {
              const idempKey = `campaign:${claimedCampaign.id}:${student.id}`;
              const { cacheGetRaw, cacheSetJson } = await import("./redis");
              if (await cacheGetRaw(idempKey)) {
                continue; // Already enrolled by an earlier run
              }
              log(`[CampaignScheduler] Automatically enrolling student ${student.firstName} ${student.lastName} (${student.id})`);
              await createFullInterviewWithQuestions({
                userId: student.id,
                types: claimedCampaign.company ? ['company'] : ['communication', 'technical', 'hr'],
                difficulty: claimedCampaign.difficulty as any,
                type: claimedCampaign.company ? 'company' : 'technical',
                company: claimedCampaign.company || null,
                simulationMode: claimedCampaign.simulationMode || 'combined',
                trendingEnabled: true,
                status: 'pending',
              });
              await cacheSetJson(idempKey, { enrolledAt: Date.now() }, 86400);
            }

            await storage.updateScheduledCampaign(claimedCampaign.id, { status: 'completed' });
            log(`[CampaignScheduler] Completed campaign: ${claimedCampaign.title}`);
          } catch (err: any) {
            console.error(`[CampaignScheduler] Failed executing campaign ${claimedCampaign.id}:`, err);
            await storage.updateScheduledCampaign(claimedCampaign.id, { status: 'failed' });
          }
        }
      } catch (err) {
        console.error("[CampaignScheduler] Worker error:", err);
      }
    }, CHECK_INTERVAL_MS);
  };

  // Only run campaign scheduler and Career-Ops job scanner on primary worker (instance 0)
  const instanceId = process.env.NODE_APP_INSTANCE || '0';
  if (instanceId === '0') {
    startCampaignSchedulerWorker();
    startBackgroundCampusJobScanner();
    log('Campaign scheduler & Career-Ops campus job scanner started on primary worker (instance 0)');
  } else {
    log(`Skipping campaign scheduler & campus job scanner on worker instance ${instanceId}`);
  }

  let shuttingDown = false;
  const gracefulShutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    log("Shutting down server gracefully...");
    stopBackgroundCampusJobScanner();
    if (campaignWorkerInterval) {
      clearInterval(campaignWorkerInterval);
    }

    const forceTimer = setTimeout(() => {
      console.error("Force exit after timeout.");
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    await evaluationQueue.drain(3500);

    // Notify connected WebSocket interview sessions with Service Restart (1012) so clients reconnect immediately
    try {
      wss.clients.forEach((client) => {
        try {
          if (client.readyState === client.OPEN) {
            client.close(1012, "Server reloading cleanly; reconnecting");
          } else {
            client.terminate();
          }
        } catch {}
      });
      wss.close();
    } catch {}

    httpServer.close(async () => {
      log("Http server closed.");
      try {
        await closeRedisConnections();
      } catch {}
      try {
        await pool.end();
        log("Database pool closed.");
      } catch {}
      process.exit(0);
    });

    // Drop idle HTTP keep-alive connections promptly so reload finishes inside PM2 kill_timeout
    try {
      (httpServer as any).closeIdleConnections?.();
    } catch {}

    // If keep-alive/streaming requests hang beyond 4.5s during reload, close remaining sockets cleanly before forceTimer (10s)
    const drainCloseTimer = setTimeout(() => {
      try {
        (httpServer as any).closeAllConnections?.();
      } catch {}
    }, 4500);
    drainCloseTimer.unref();
  };

  process.on("SIGTERM", gracefulShutdown);
  process.on("SIGINT", gracefulShutdown);
  // Windows PM2 graceful reload support via shutdown_with_message IPC
  process.on("message", (msg) => {
    if (msg === "shutdown") {
      gracefulShutdown();
    }
  });
})();
