# Skillnox AI System Capability & Module Status

## Live Production Endpoint
- **Public URL:** `https://skillnoxai.kitaghire.in` (Cloudflare Tunnel -> 4-worker PM2 Node.js cluster on `:5070`)
- **Health Check:** `GET https://skillnoxai.kitaghire.in/api/health` -> `200 {"status":"healthy","service":"skillnox-api"}`

---

## System Feature Matrix

| Module / Feature | Status | Implementation Stack | Production Notes |
| :--- | :---: | :--- | :--- |
| **Role-Based Auth & Sessions** | ✅ Production | JWT httpOnly Cookie + Argon2id / Bcrypt / Scrypt ([`server/auth.ts`](file:///c:/Users/Admin/Documents/skillnox_ai/server/auth.ts)) | 2-tier L1 (`10s`) + Redis (`90s`) user cache + Pub/Sub eviction; Redis IP & account rate limits |
| **Adaptive Live AI Interviews** | ✅ Production | WebSocket (`ws` `1012` reconnect), [`server/websocket.ts`](file:///c:/Users/Admin/Documents/skillnox_ai/server/websocket.ts) | 3-turn max repeat per topic with struggle/skip transitions, `EvaluationQueue` retry backoff (`8` concurrent, `3` retries), Brevo score emails |
| **Cloud AI Pool (Zero Ollama RAM)** | ✅ Production | Groq (`openai/gpt-oss-20b`) + NVIDIA NIM (`nemotron-3.5-bolt-e4b`) | Dual FastAPI instances (`:8060` & `:8061`), `CLOUD_LLM_CONCURRENCY=150`, shared Redis `429` cooldowns (`p50 = 669 ms`, `p95 = 976 ms`) |
| **Speech-to-Text (STT) & TTS** | ✅ Production | Groq Whisper (`whisper-large-v3-turbo`) + Faster-Whisper; Edge-TTS | Multi-key Groq rotation with automatic local Faster-Whisper fallback (`Semaphore(2)`) |
| **Off-Thread Resume Upload & ATS** | ✅ Production | Node `worker_threads` (`pdf-parse`, `pdfjs-dist`, `mammoth`) | `4` PDF workers + `12` AI slots per Node worker, SHA-256 deterministic score cache |
| **Career-Ops Job Intelligence** | ✅ Production | [`server/careerOpsService.ts`](file:///c:/Users/Admin/Documents/skillnox_ai/server/careerOpsService.ts), [`services/career-ops/`](file:///c:/Users/Admin/Documents/skillnox_ai/services/career-ops) (`9480835ca`) | 67 curated India IT Giants, Banking, Top MNCs & Wellfound India Startups (`3,225` non-archived `scanned_jobs` rows as of `2026-12-17`); 1-page Chrome PDF CV tailoring |
| **Admin Job Discovery (`scan.mjs`)** | ✅ Production | [`AdminJobScanButton.tsx`](file:///c:/Users/Admin/Documents/skillnox_ai/client/src/components/AdminJobScanButton.tsx) | Dedicated **`Scan & Refresh Jobs`** control on `/admin` & `/admin/career-ops` (no global crawl, no Internshala/Instahyre) |
| **Redis Caching & Locks Layer** | ✅ Production | `skillnoxai-redis` Docker (`127.0.0.1:6382`), [`server/redis.ts`](file:///c:/Users/Admin/Documents/skillnox_ai/server/redis.ts) | Fail-open `5s` circuit breaker, SWR catalog snapshot caching, distributed locks, live telemetry |
| **Stress Testing & PyTest Suites** | ✅ Passed (`50m`) | `k6 v0.54.0` ([`load-tests/`](file:///c:/Users/Admin/Documents/skillnox_ai/load-tests)) + `pytest 9.2.0` ([`python-ai/tests/`](file:///c:/Users/Admin/Documents/skillnox_ai/python-ai/tests)) | 4-worker `mock_50m` (`45m` up to `1,000` VUs + `5m` self-drain): **`0.000%`** error rate, **`p99 ≤ 530 ms`** (`ack p99 = 18 ms`, `14,101` scorecards, [`LOAD_TEST_REPORT.md`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/LOAD_TEST_REPORT.md)); 17-test PyTest (`45%` cov) |

---

## Core Architecture Components

1. **Frontend (`client/src/`):** React 18, Vite 6, TailwindCSS, shadcn/Radix UI, TanStack Query v5, Wouter.
2. **Application Cluster (`server/`):** Express on Node 22 (`4` PM2 cluster workers on `:5070`), `pg.Pool` (`DB_POOL_MAX=12` per worker), `ioredis` (`:6382`), `EvaluationQueue` priority worker, `worker_threads` PDF parsing, and background job scanner (`instance 0`).
3. **Python AI Microservices (`python-ai/`):** Two FastAPI/Uvicorn workers (`:8060` + `:8061`) powered by async Groq + NVIDIA NIM pools (`httpx`, `max_connections=250`) and `redis.asyncio` coordination.
4. **Database (`shared/schema.ts` -> PostgreSQL 18 `kitaghire`):** **17 Drizzle tables** (13 core interview/analytics tables: `sessions`, `users`, `resumes`, `job_descriptions`, `interviews`, `proctoring_logs`, `interview_questions`, `personality_assessments`, `placement_probabilities`, `gd_sessions`, `system_logs`, `global_settings`, `daily_analytics`; plus 4 Career-Ops & campaign scheduling tables: `scanned_jobs`, `career_applications`, `interview_slots`, `scheduled_campaigns`).
