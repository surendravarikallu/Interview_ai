import Redis from "ioredis";
import { randomUUID } from "crypto";

const REDIS_URL = process.env.REDIS_URL || "redis://127.0.0.1:6382";
const KEY_PREFIX = process.env.REDIS_KEY_PREFIX || "skillnoxai:";
const CIRCUIT_OPEN_MS = 5000;

let primaryClient: Redis | null = null;
let subscriberClient: Redis | null = null;
let circuitOpenUntil = 0;
let initialized = false;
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
        commandTimeout: 2500,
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

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  const client = getClient();
  if (!client || client.status !== "ready") return null;
  try {
    const raw = await client.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch (err) {
    tripCircuit(err);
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

export async function cacheIncr(key: string, ttlSeconds?: number): Promise<number | null> {
  const client = getClient();
  if (!client || client.status !== "ready") return null;
  try {
    const val = await client.incr(key);
    if (ttlSeconds && ttlSeconds > 0) {
      await client.expire(key, Math.floor(ttlSeconds));
    }
    return val;
  } catch (err) {
    tripCircuit(err);
    return null;
  }
}

/**
 * Two-tier L1 + L2 Stale-While-Revalidate cache with single-flight coalescing.
 * When softTtlSeconds elapses, serves stale data in <1ms and triggers one background refresh.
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

  const envelope = await cacheGetJson<{ data: T; storedAt: number }>(key);
  if (envelope && typeof envelope.storedAt === "number") {
    const ageSec = (now - envelope.storedAt) / 1000;
    if (l1Map) {
      l1Map.set(key, { value: envelope.data, expiresAt: now + l1TtlMs });
    }
    if (ageSec >= softTtlSeconds) {
      // Background refresh guarded by distributed lock so only 1 worker refreshes
      void (async () => {
        const lockToken = await acquireDistributedLock(`swr-lock:${key}`, 25_000);
        if (!lockToken) return;
        try {
          const fresh = await fetcher();
          await cacheSetJson(key, { data: fresh, storedAt: Date.now() }, ttlSeconds);
          if (l1Map) {
            l1Map.set(key, { value: fresh, expiresAt: Date.now() + l1TtlMs });
          }
        } catch {} finally {
          await releaseDistributedLock(`swr-lock:${key}`, lockToken);
        }
      })();
    }
    return envelope.data;
  }

  // Cold miss: coalesce identical concurrent requests inside this worker
  let inflight = inflightSWR.get(key) as Promise<T> | undefined;
  if (!inflight) {
    inflight = (async () => {
      const fresh = await fetcher();
      await cacheSetJson(key, { data: fresh, storedAt: Date.now() }, ttlSeconds);
      if (l1Map) {
        l1Map.set(key, { value: fresh, expiresAt: Date.now() + l1TtlMs });
      }
      return fresh;
    })().finally(() => {
      inflightSWR.delete(key);
    });
    inflightSWR.set(key, inflight);
  }
  return await inflight;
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

export async function checkFixedWindowRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const client = getClient();
  if (!client || client.status !== "ready") {
    return { allowed: true, remaining: maxRequests, retryAfterSeconds: 0 };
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
    return { allowed: true, remaining: maxRequests, retryAfterSeconds: 0 };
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
    if (primaryClient) {
      await primaryClient.quit().catch(() => primaryClient?.disconnect());
      primaryClient = null;
    }
  } catch {}
}
