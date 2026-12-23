import Redis from "ioredis";
import { randomUUID, createHash } from "crypto";
import { gzip, gunzip } from "zlib";
import { promisify } from "util";
import { createLocalRateLimiter } from "./security";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);
const SWR_GZIP_PREFIX = "gz:";
const SWR_GZIP_THRESHOLD_BYTES = 32_768;

const REDIS_URL = process.env.REDIS_URL || "redis://127.0.0.1:6382";
const KEY_PREFIX = process.env.REDIS_KEY_PREFIX || "skillnoxai:";
const CIRCUIT_OPEN_MS = 5000;

let primaryClient: Redis | null = null;
let bulkClient: Redis | null = null;
let subscriberClient: Redis | null = null;
let circuitOpenUntil = 0;
let bulkCircuitOpenUntil = 0;
let initialized = false;
let bulkInitialized = false;
const channelListeners = new Map<string, Set<(payload: any) => void>>();
const inflightSWR = new Map<string, Promise<any>>();

const UNLOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

const EXTEND_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
else
  return 0
end
`;

const RATE_LIMIT_LUA = `
local current = redis.call("incr", KEYS[1])
if current == 1 then
  redis.call("expire", KEYS[1], ARGV[1])
end
local ttl = redis.call("ttl", KEYS[1])
if ttl == -1 then
  redis.call("expire", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

function tripCircuit(err?: unknown): void {
  const wasHealthy = Date.now() > circuitOpenUntil;
  circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
  if (wasHealthy && err) {
    console.warn(`[Redis] Fail-open circuit tripped for 5s:`, (err as any)?.message || err);
  }
}

export function isRedisHealthy(): boolean {
  if (Date.now() < circuitOpenUntil) return false;
  return Boolean(primaryClient && primaryClient.status === "ready");
}

function getClient(): Redis | null {
  if (!REDIS_URL) return null;
  if (!initialized) {
    initialized = true;
    try {
      primaryClient = new Redis(REDIS_URL, {
        keyPrefix: KEY_PREFIX,
        maxRetriesPerRequest: 1,
        connectTimeout: 1500,
        commandTimeout: 1400,
        enableOfflineQueue: false,
        lazyConnect: false,
        retryStrategy: (times) => Math.min(times * 500, 5000),
      });
      primaryClient.on("error", (err) => tripCircuit(err));
      primaryClient.on("ready", () => {
        circuitOpenUntil = 0;
      });
    } catch (err) {
      tripCircuit(err);
      primaryClient = null;
    }
  }
  return Date.now() < circuitOpenUntil ? null : primaryClient;
}

function tripBulkCircuit(err?: unknown): void {
  const wasHealthy = Date.now() > bulkCircuitOpenUntil;
  bulkCircuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
  if (wasHealthy && err) {
    console.warn(`[Redis:Bulk] Fail-open circuit tripped for 5s:`, (err as any)?.message || err);
  }
}

// Dedicated connection with a higher timeout for multi-MB snapshots (catalog:snapshot, analytics)
function getBulkClient(): Redis | null {
  if (!REDIS_URL) return null;
  if (!bulkInitialized) {
    bulkInitialized = true;
    try {
      bulkClient = new Redis(REDIS_URL, {
        keyPrefix: KEY_PREFIX,
        maxRetriesPerRequest: 1,
        connectTimeout: 1500,
        commandTimeout: 4500,
        enableOfflineQueue: false,
        lazyConnect: false,
        retryStrategy: (times) => Math.min(times * 500, 5000),
      });
      bulkClient.on("error", (err) => tripBulkCircuit(err));
      bulkClient.on("ready", () => {
        bulkCircuitOpenUntil = 0;
      });
    } catch (err) {
      tripBulkCircuit(err);
      bulkClient = null;
    }
  }
  return Date.now() < bulkCircuitOpenUntil ? null : bulkClient;
}

function ensureSubscriber(): void {
  if (subscriberClient || !REDIS_URL) return;
  try {
    subscriberClient = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });
    subscriberClient.on("error", () => {});
    subscriberClient.on("ready", () => {
      for (const ch of Array.from(channelListeners.keys())) {
        void subscriberClient?.subscribe(`${KEY_PREFIX}${ch}`).catch(() => {});
      }
    });
    subscriberClient.on("message", (fullChannel, rawMsg) => {
      const bareChannel = fullChannel.startsWith(KEY_PREFIX)
        ? fullChannel.slice(KEY_PREFIX.length)
        : fullChannel;
      const listeners = channelListeners.get(bareChannel);
      if (!listeners || listeners.size === 0) return;
      let parsed: any = rawMsg;
      try {
        parsed = JSON.parse(rawMsg);
      } catch {}
      listeners.forEach((fn) => {
        try {
          fn(parsed);
        } catch {}
      });
    });
    for (const ch of Array.from(channelListeners.keys())) {
      void subscriberClient.subscribe(`${KEY_PREFIX}${ch}`).catch(() => {});
    }
  } catch {
    subscriberClient = null;
  }
}

// Initialize lazily on module load in server runtime
getClient();

export async function cacheGetRaw(key: string): Promise<string | null> {
  const client = getClient();
  if (!client || client.status !== "ready") return null;
  try {
    return await client.get(key);
  } catch (err) {
    tripCircuit(err);
    return null;
  }
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  const client = getClient();
  if (!client || client.status !== "ready") return null;
  let raw: string | null = null;
  try {
    raw = await client.get(key);
  } catch (err) {
    tripCircuit(err);
    return null;
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Corrupted or non-JSON value (e.g. legacy raw string) must not trip global transport circuit breaker
    return null;
  }
}

export async function cacheSetJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  const client = getClient();
  if (!client || client.status !== "ready") return;
  try {
    const serialized = JSON.stringify(value);
    if (ttlSeconds > 0) {
      await client.set(key, serialized, "EX", Math.max(1, Math.floor(ttlSeconds)));
    } else {
      await client.set(key, serialized);
    }
  } catch (err) {
    tripCircuit(err);
  }
}

export async function cacheDel(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const client = getClient();
  if (!client || client.status !== "ready") return;
  try {
    await client.del(...keys);
  } catch (err) {
    tripCircuit(err);
  }
}

const INCR_TTL_LUA = `
local val = redis.call("incr", KEYS[1])
if val == 1 and tonumber(ARGV[1]) > 0 then
  redis.call("expire", KEYS[1], ARGV[1])
end
return val
`;

export async function cacheIncr(key: string, ttlSeconds?: number): Promise<number | null> {
  const client = getClient();
  if (!client || client.status !== "ready") return null;
  try {
    if (ttlSeconds && ttlSeconds > 0) {
      const val = await client.eval(INCR_TTL_LUA, 1, key, String(Math.floor(ttlSeconds)));
      return Number(val);
    }
    return await client.incr(key);
  } catch (err) {
    tripCircuit(err);
    return null;
  }
}

export async function appendMetricListScore(
  interviewId: string,
  field: "emotion" | "confidence" | "communication" | "voice",
  score: number,
  ttlSeconds = 7200,
): Promise<void> {
  const client = getClient();
  if (!client || client.status !== "ready") return;
  const key = `metrics:${interviewId}:${field}`;
  try {
    const pipeline = client.pipeline();
    pipeline.rpush(key, String(score));
    pipeline.ltrim(key, -500, -1);
    pipeline.expire(key, ttlSeconds);
    await pipeline.exec();
  } catch (err) {
    tripCircuit(err);
  }
}

export async function readMetricListScores(interviewId: string): Promise<{
  emotionScores: number[];
  confidenceScores: number[];
  communicationScores: number[];
  voiceScores: number[];
} | null> {
  const client = getClient();
  if (!client || client.status !== "ready") return null;
  try {
    const pipeline = client.pipeline();
    pipeline.lrange(`metrics:${interviewId}:emotion`, 0, -1);
    pipeline.lrange(`metrics:${interviewId}:confidence`, 0, -1);
    pipeline.lrange(`metrics:${interviewId}:communication`, 0, -1);
    pipeline.lrange(`metrics:${interviewId}:voice`, 0, -1);
    const res = await pipeline.exec();
    if (!res) return null;
    const toNums = (idx: number): number[] => {
      const raw = res[idx]?.[1];
      if (!Array.isArray(raw)) return [];
      return raw.map((v) => Number(v)).filter((n) => Number.isFinite(n));
    };
    return {
      emotionScores: toNums(0),
      confidenceScores: toNums(1),
      communicationScores: toNums(2),
      voiceScores: toNums(3),
    };
  } catch (err) {
    tripCircuit(err);
    return null;
  }
}

export async function clearMetricListScores(interviewId: string): Promise<void> {
  const client = getClient();
  if (!client || client.status !== "ready") return;
  try {
    await client.del(
      `metrics:${interviewId}:emotion`,
      `metrics:${interviewId}:confidence`,
      `metrics:${interviewId}:communication`,
      `metrics:${interviewId}:voice`,
    );
  } catch {}
}

const MAX_L1_MAP_SIZE = 25;
function setBoundedL1<T>(map: Map<string, { value: T; expiresAt: number }>, key: string, entry: { value: T; expiresAt: number }) {
  if (!map.has(key) && map.size >= MAX_L1_MAP_SIZE) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, entry);
}

/**
 * Two-tier L1 + L2 Stale-While-Revalidate cache with cross-worker single-flight coalescing.
 * Uses the dedicated bulk Redis connection so large payloads never stall auth/lock control traffic.
 */
export async function getCachedSWR<T>(options: {
  key: string;
  ttlSeconds: number;
  softTtlSeconds: number;
  fetcher: () => Promise<T>;
  l1Map?: Map<string, { value: T; expiresAt: number }>;
  l1TtlMs?: number;
}): Promise<T> {
  const { key, ttlSeconds, softTtlSeconds, fetcher, l1Map, l1TtlMs = 8000 } = options;
  const now = Date.now();

  if (l1Map) {
    const l1 = l1Map.get(key);
    if (l1 && l1.expiresAt > now) {
      return l1.value;
    }
  }

  const readEnvelope = async (): Promise<{ data: T; storedAt: number } | null> => {
    const bClient = getBulkClient();
    if (!bClient || bClient.status !== "ready") return null;
    let raw: string | null = null;
    try {
      raw = await bClient.get(key);
    } catch (err) {
      tripBulkCircuit(err);
      return null;
    }
    if (!raw) return null;
    try {
      const jsonStr = raw.startsWith(SWR_GZIP_PREFIX)
        ? (await gunzipAsync(Buffer.from(raw.slice(SWR_GZIP_PREFIX.length), "base64"))).toString("utf-8")
        : raw;
      return JSON.parse(jsonStr) as { data: T; storedAt: number };
    } catch {
      return null;
    }
  };

  const writeEnvelope = async (data: T): Promise<void> => {
    const bClient = getBulkClient();
    if (!bClient || bClient.status !== "ready") return;
    try {
      const jsonStr = JSON.stringify({ data, storedAt: Date.now() });
      const payload =
        jsonStr.length > SWR_GZIP_THRESHOLD_BYTES
          ? SWR_GZIP_PREFIX + (await gzipAsync(Buffer.from(jsonStr, "utf-8"))).toString("base64")
          : jsonStr;
      await bClient.set(key, payload, "EX", Math.max(1, Math.floor(ttlSeconds)));
    } catch (err) {
      tripBulkCircuit(err);
    }
  };

  const envelope = await readEnvelope();
  if (envelope && typeof envelope.storedAt === "number") {
    const ageSec = (now - envelope.storedAt) / 1000;
    if (l1Map) {
      setBoundedL1(l1Map, key, { value: envelope.data, expiresAt: now + l1TtlMs });
    }
    if (ageSec >= softTtlSeconds) {
      void (async () => {
        const lockToken = await acquireDistributedLock(`swr-lock:${key}`, 25_000);
        if (!lockToken) return;
        try {
          const fresh = await fetcher();
          await writeEnvelope(fresh);
          if (l1Map) {
            setBoundedL1(l1Map, key, { value: fresh, expiresAt: Date.now() + l1TtlMs });
          }
        } catch {} finally {
          await releaseDistributedLock(`swr-lock:${key}`, lockToken);
        }
      })();
    }
    return envelope.data;
  }

  // Cold miss: coalesce inside this worker and across sibling workers via short Redis single-flight lock
  let inflight = inflightSWR.get(key) as Promise<T> | undefined;
  if (!inflight) {
    inflight = (async () => {
      const coldLockKey = `swr-cold:${key}`;
      const coldLock = await acquireDistributedLock(coldLockKey, 15_000);
      if (!coldLock && isRedisHealthy()) {
        for (let i = 0; i < 20; i++) {
          await new Promise((r) => setTimeout(r, 140 + Math.floor(Math.random() * 35)));
          const warmed = await readEnvelope();
          if (warmed?.data !== undefined) {
            if (l1Map) {
              setBoundedL1(l1Map, key, { value: warmed.data, expiresAt: Date.now() + l1TtlMs });
            }
            return warmed.data;
          }
        }
      }
      try {
        const fresh = await fetcher();
        // Avoid overwriting another leader's fresher snapshot if this worker lost the cold-miss lock race
        if (coldLock || !isRedisHealthy() || !(await readEnvelope())) {
          await writeEnvelope(fresh);
        }
        if (l1Map) {
          setBoundedL1(l1Map, key, { value: fresh, expiresAt: Date.now() + l1TtlMs });
        }
        return fresh;
      } finally {
        if (coldLock) await releaseDistributedLock(coldLockKey, coldLock);
      }
    })().finally(() => {
      inflightSWR.delete(key);
    });
    inflightSWR.set(key, inflight);
  }
  return await inflight;
}

function aiKeyFingerprint(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex").slice(0, 12);
}

export function hashIdentifier(raw: string): string {
  return createHash("sha256").update(raw).digest("hex").slice(0, 24);
}

export async function markAiKeyCooldown(provider: string, rawKey: string, cooldownSeconds: number): Promise<void> {
  const client = getClient();
  if (!client || client.status !== "ready" || !rawKey) return;
  try {
    await client.set(
      `ai:cooldown:${provider}:${aiKeyFingerprint(rawKey)}`,
      "1",
      "PX",
      Math.max(1000, Math.floor(cooldownSeconds * 1000)),
    );
  } catch (err) {
    tripCircuit(err);
  }
}

export async function isAiKeyInCooldown(provider: string, rawKey: string): Promise<boolean> {
  const client = getClient();
  if (!client || client.status !== "ready" || !rawKey) return false;
  try {
    const val = await client.get(`ai:cooldown:${provider}:${aiKeyFingerprint(rawKey)}`);
    return Boolean(val);
  } catch {
    return false;
  }
}

export async function acquireDistributedLock(lockKey: string, ttlMs: number): Promise<string | null> {
  const client = getClient();
  if (!client || client.status !== "ready") return null;
  const token = randomUUID();
  try {
    const res = await client.set(lockKey, token, "PX", Math.max(500, ttlMs), "NX");
    return res === "OK" ? token : null;
  } catch (err) {
    tripCircuit(err);
    return null;
  }
}

export async function extendDistributedLock(lockKey: string, token: string, ttlMs: number): Promise<boolean> {
  const client = getClient();
  if (!client || client.status !== "ready") return false;
  try {
    const res = await client.eval(EXTEND_LOCK_LUA, 1, lockKey, token, String(Math.max(500, ttlMs)));
    return Number(res) === 1;
  } catch {
    return false;
  }
}

export async function releaseDistributedLock(lockKey: string, token: string): Promise<void> {
  const client = getClient();
  if (!client || client.status !== "ready") return;
  try {
    await client.eval(UNLOCK_LUA, 1, lockKey, token);
  } catch {}
}

const localTurnLocks = new Map<string, Promise<void>>();

export async function withInterviewTurnLock<T>(
  interviewId: string,
  fn: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; reason: "busy" }> {
  if (localTurnLocks.has(interviewId)) {
    return { ok: false, reason: "busy" };
  }

  let releaseLocal!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseLocal = resolve;
  });
  localTurnLocks.set(interviewId, gate);

  const client = getClient();
  const lockKey = `interview:turn:${interviewId}`;
  let distToken: string | null = null;
  const useRedisLock = Boolean(client && client.status === "ready");

  try {
    if (useRedisLock) {
      distToken = await acquireDistributedLock(lockKey, 25000);
      if (!distToken) {
        return { ok: false, reason: "busy" };
      }
    }
    const value = await fn();
    return { ok: true, value };
  } finally {
    if (distToken) {
      await releaseDistributedLock(lockKey, distToken);
    }
    if (localTurnLocks.get(interviewId) === gate) {
      localTurnLocks.delete(interviewId);
    }
    releaseLocal();
  }
}

/** True while an answer for this interview is still being processed, on any worker. */
export async function isInterviewTurnActive(interviewId: string): Promise<boolean> {
  if (localTurnLocks.has(interviewId)) return true;
  const client = getClient();
  if (!client || client.status !== "ready") return false;
  try {
    return (await client.exists(`interview:turn:${interviewId}`)) === 1;
  } catch {
    return false;
  }
}

// Used when Redis is unreachable, so an outage never switches off login brute-force protection.
// Counts are per worker, making the effective ceiling (limit × workers) until Redis returns.
const localRateWindow = createLocalRateLimiter();

export async function checkFixedWindowRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const client = getClient();
  if (!client || client.status !== "ready") {
    return localRateWindow(key, maxRequests, windowSeconds);
  }
  try {
    const res = (await client.eval(RATE_LIMIT_LUA, 1, key, String(Math.max(1, windowSeconds)))) as [number, number];
    const count = Number(res?.[0] || 0);
    const ttl = Math.max(1, Number(res?.[1] || windowSeconds));
    return {
      allowed: count <= maxRequests,
      remaining: Math.max(0, maxRequests - count),
      retryAfterSeconds: count > maxRequests ? ttl : 0,
    };
  } catch {
    return localRateWindow(key, maxRequests, windowSeconds);
  }
}

export async function publishCacheEvent(channel: string, payload: unknown): Promise<void> {
  const client = getClient();
  if (!client || client.status !== "ready") return;
  try {
    await client.publish(`${KEY_PREFIX}${channel}`, JSON.stringify(payload));
  } catch {}
}

export function subscribeCacheEvent(channel: string, handler: (payload: any) => void): void {
  let set = channelListeners.get(channel);
  if (!set) {
    set = new Set();
    channelListeners.set(channel, set);
  }
  set.add(handler);
  ensureSubscriber();
  if (subscriberClient && subscriberClient.status === "ready") {
    void subscriberClient.subscribe(`${KEY_PREFIX}${channel}`).catch(() => {});
  }
}

export async function getRedisTelemetry(): Promise<{
  connected: boolean;
  status: string;
  latencyMs: number | null;
  hitRatePct: number | null;
  usedMemoryMb: number | null;
  keysCount: number | null;
}> {
  const client = getClient();
  if (!client || client.status !== "ready") {
    return {
      connected: false,
      status: primaryClient?.status || "disconnected",
      latencyMs: null,
      hitRatePct: null,
      usedMemoryMb: null,
      keysCount: null,
    };
  }
  try {
    const t0 = Date.now();
    await client.ping();
    const latencyMs = Date.now() - t0;
    const [statsInfo, memInfo, dbSize] = await Promise.all([
      client.info("stats"),
      client.info("memory"),
      client.dbsize(),
    ]);
    const hitsMatch = statsInfo.match(/keyspace_hits:(\d+)/);
    const missesMatch = statsInfo.match(/keyspace_misses:(\d+)/);
    const memMatch = memInfo.match(/used_memory:(\d+)/);
    const hits = hitsMatch ? parseInt(hitsMatch[1], 10) : 0;
    const misses = missesMatch ? parseInt(missesMatch[1], 10) : 0;
    const total = hits + misses;
    const hitRatePct = total > 0 ? Math.round((hits / total) * 1000) / 10 : 100;
    const usedMemoryMb = memMatch ? Math.round((parseInt(memMatch[1], 10) / (1024 * 1024)) * 10) / 10 : null;
    return {
      connected: true,
      status: "ready",
      latencyMs,
      hitRatePct,
      usedMemoryMb,
      keysCount: Number(dbSize || 0),
    };
  } catch {
    return {
      connected: false,
      status: "degraded",
      latencyMs: null,
      hitRatePct: null,
      usedMemoryMb: null,
      keysCount: null,
    };
  }
}

export async function closeRedisConnections(): Promise<void> {
  try {
    if (subscriberClient) {
      await subscriberClient.quit().catch(() => subscriberClient?.disconnect());
      subscriberClient = null;
    }
  } catch {}
  try {
    if (bulkClient) {
      await bulkClient.quit().catch(() => bulkClient?.disconnect());
      bulkClient = null;
    }
  } catch {}
  try {
    if (primaryClient) {
      await primaryClient.quit().catch(() => primaryClient?.disconnect());
      primaryClient = null;
    }
  } catch {}
}
