# Redis & High-Concurrency Architecture (`100+` Concurrent Users)

This document describes the multi-tier caching, off-thread PDF extraction, connection pooling, and cluster coherence implemented in Skillnox AI.

```mermaid
flowchart TB
  Users["100+ Concurrent Students & Admins"] --> Cluster["skillnoxai-prod (4x PM2 Cluster :5070)"]
  Cluster -->|"L1 RAM + L2 Fail-Open Redis (<1ms)"| Redis[("skillnoxai-redis Docker<br/>127.0.0.1:6382 · 512MB allkeys-lru · AOF")]
  Cluster -->|"Off-Thread PDFParse / pdfjs-dist"| Workers["Node worker_threads (4 / worker)"]
  Cluster -->|"pg.Pool max=20 / worker"| PG[("PostgreSQL 18 kitaghire :5432")]
  Cluster -->|"Round-Robin Failover"| Py1["skillnox-ai-engine (:8060)"]
  Cluster -->|"Round-Robin Failover"| Py2["skillnox-ai-engine-standby (:8061)"]
  Py1 <-->|"Shared 429 Cooldowns & Eval Cache"| Redis
  Py2 <-->|"Shared 429 Cooldowns & Eval Cache"| Redis
```

---

## 1. Dedicated Redis Container (`skillnoxai-redis`)

Defined in [docker-compose.redis.yml](file:///C:/Users/Admin/Documents/skillnox_ai/docker-compose.redis.yml):
- **Image:** `redis:7-alpine`
- **Port Binding:** `127.0.0.1:6382:6379` (isolated from `skillnox-redis` on `:6381` and `trustvault-redis` on `:6385`)
- **Memory & Eviction:** `--maxmemory 512mb --maxmemory-policy allkeys-lru`
- **Durability:** `--appendonly yes --appendfsync everysec --save ""` (prevents RDB fork latency spikes)

---

## 2. Fail-Open Node Redis Client ([server/redis.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/redis.ts))

- Uses a primary `ioredis` client (`connectTimeout: 1500`, `commandTimeout: 2500`, `enableOfflineQueue: false`) plus a dedicated `subscriberClient` for Pub/Sub invalidation.
- **5s Circuit Breaker:** If Redis disconnects or times out, requests bypass Redis in `0ms` and fall back cleanly to PostgreSQL/L1 memory without throwing `500` or false `401` errors.
- **Key Primitives:**
  - `getCachedSWR`: L1 RAM + Redis L2 Stale-While-Revalidate cache with single-flight coalescing and `SET NX` background refresh lock (`swr-lock:*`).
  - `acquireDistributedLock` / `extendDistributedLock` / `releaseDistributedLock`: token-fenced atomic Lua locks.
  - `checkFixedWindowRateLimit`: atomic `INCR + EXPIRE` Lua rate limiter.
  - `publishCacheEvent` / `subscribeCacheEvent`: cross-worker cache invalidation (`cache:user:evict`, `cache:catalog:evict`).

---

## 3. Caching & Concurrency Map

| Layer / Endpoint | Storage & TTL | Concurrency / Fault Guard |
| :--- | :--- | :--- |
| **`isAuthenticated` User Lookup** ([auth.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/auth.ts)) | L1 `10s` + Redis `auth:user:{userId}` (`90s`) + Pub/Sub evict | Single-flight `inflightUserFetches`; transient DB errors return `503 Retry-After: 2` instead of `401` |
| **Scanned Jobs Catalog** ([careerOpsService.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/careerOpsService.ts)) | SWR L1 `12s` + Redis `catalog:snapshot:v{ver}` (`120s` TTL / `45s` softTTL) | Pub/Sub `cache:catalog:evict` clears all 4 workers immediately on mutation |
| **Resume Upload Pipeline** ([routes.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/routes.ts)) | `resume:user:{userId}` (`5m`), `resume:hash:{sha256}` (`7d`), `lock:upload:{userId}` (`35s`) | Off-thread `worker_threads` PDF extraction (`4`/worker), `12` AI slots/worker, hash coalescing, deterministic local fallback (`never Score=0`) |
| **Career-Ops Job Polling** ([routes.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/routes.ts)) | Redis `careerops:job:{jobId}` (`1h`) + disk JSON fallback | Client polls every `3000ms` and pauses when `document.hidden` |
| **Admin Stats & Skill Gaps** ([routes.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/routes.ts)) | `admin:stats:summary` (`30s`), `admin:skill-gaps` (`60s`) | Eliminates multi-second cohort scans under concurrent refreshes |
| **Dual Python AI Pools** ([llm_models.py](file:///C:/Users/Admin/Documents/skillnox_ai/python-ai/models/llm_models.py)) | `ai:cooldown:{provider}:{hash}`, `ai:resume:{sha256}` (`24h`), `ai:eval:{sha256}` (`10m`) | `MGET` key filtering skips `429` keys across `:8060` & `:8061` in `0ms` |

---

## 4. PostgreSQL 18 Optimizations (`kitaghire`)

- **Connection Pool ([server/db.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/db.ts)):** `max: 20` per worker, `keepAlive: true`, `connectionTimeoutMillis: 10000`, `statement_timeout: 20000`, `query_timeout: 25000`.
- **Single-Query Catalog Stats ([server/storage.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/storage.ts)):** `getScannedJobsStats()` uses a single SQL CTE instead of 3 parallel pool checkouts.
- **Indexes:** Concurrent indexes `idx_resumes_content_hash` (functional `(parsed_data->>'contentHash')`), `idx_resumes_user_id`, and `idx_scanned_jobs_active` (`live_status, is_archived, last_scanned_at DESC`).
- **Online DB Tuning:** `effective_cache_size = '8GB'`, `work_mem = '16MB'`, `maintenance_work_mem = '256MB'`, `random_page_cost = 1.1`, `checkpoint_timeout = '15min'`, `checkpoint_completion_target = 0.9`.
