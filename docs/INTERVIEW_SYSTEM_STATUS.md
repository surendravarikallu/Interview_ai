# Skillnox AI System Capability & Module Status

## System Feature Matrix

| Module / Feature | Status | Implementation Stack | Production Notes |
| :--- | :---: | :--- | :--- |
| **Role-Based Auth & Shared Passwords** | ✅ Production | JWT + Argon2id / Bcrypt / Scrypt ([server/auth.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/auth.ts)) | 2-tier L1 (`10s`) + Redis (`90s`) user cache + Pub/Sub eviction; `503` on transient DB errors; Redis IP rate limits |
| **Adaptive Live AI Interviews** | ✅ Production | WebSocket (`ws` `1012` reconnect), [server/websocket.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/websocket.ts) | 3-turn max repeat per topic with struggle/skip transitions, single-flight completion & Brevo score emails |
| **Cloud AI Pool (Dual Python FastAPI)** | ✅ Production | Groq (`openai/gpt-oss-20b`) + NVIDIA NIM (`nemotron-3.5-bolt-e4b`) | Dual instances (`:8060` & `:8061`), `CLOUD_LLM_CONCURRENCY=150`, shared Redis `429` key cooldowns & eval cache |
| **Speech-to-Text (STT) & TTS** | ✅ Production | Groq Whisper (`whisper-large-v3-turbo`) + Faster-Whisper; Edge-TTS | 3-key Groq rotation with automatic local Whisper fallback |
| **Off-Thread Resume Upload & ATS** | ✅ Production | Node `worker_threads` (`pdf-parse`, `pdfjs-dist`, `mammoth`) | `4` PDF workers + `12` AI slots per Node worker, SHA-256 deterministic score cache (Redis + indexed DB), never-zero fallback |
| **Career-Ops Job Intelligence** | ✅ Production | [server/careerOpsService.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/careerOpsService.ts), [services/career-ops/](file:///C:/Users/Admin/Documents/skillnox_ai/services/career-ops) | India-first cached job feed (`scanned_jobs`), 1-page/2-page Chrome headless PDF CV tailoring (`generate-pdf.mjs`), Redis job progress |
| **Admin Job Discovery (`scan.mjs`)** | ✅ Production | [AdminJobScanButton.tsx](file:///C:/Users/Admin/Documents/skillnox_ai/client/src/components/AdminJobScanButton.tsx) | Dedicated **`Scan & Refresh Jobs`** button on `/admin` and `/admin/career-ops` running `scan.mjs` + `scan-ats-full.mjs` with live progress |
| **Redis Caching & Locks Layer** | ✅ Production | `skillnoxai-redis` Docker (`127.0.0.1:6382`), [server/redis.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/redis.ts) | Fail-open `5s` circuit breaker, SWR catalog snapshot caching, distributed upload & scan locks, live telemetry |
| **Campaign Scheduler & Slots** | ✅ Production | Instance-0 cron + atomic DB claims ([server/index.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/index.ts)) | Automated batch interview creation, orphan interview sweeper, past-slot enforcement |
| **Placement Predictor** | ✅ Production | Scikit-Learn + Drizzle (`placement_probabilities`) | Predicts 30/60/90-day placement probability cached in Redis (`60s`) |

---

## Core Architecture Components

1. **Frontend (`client/src/`):** React 18, Vite 6, TailwindCSS, shadcn/Radix UI, TanStack Query v5, Wouter.
2. **Application Cluster (`server/`):** Express on Node 22 (`4` PM2 cluster workers on `:5070`), `pg.Pool` (`max: 20` per worker), `ioredis` (`:6382`), `worker_threads` PDF parsing, and background job scanner (`instance 0`).
3. **Python AI Microservices (`python-ai/`):** Two FastAPI/Uvicorn workers (`:8060` + `:8061`) powered by async cloud LLM/STT pools and `redis.asyncio` coordination.
4. **Database (`shared/schema.ts` -> PostgreSQL 18 `kitaghire`):** `17` Drizzle tables: `sessions`, `users`, `resumes`, `job_descriptions`, `scanned_jobs`, `career_applications`, `interviews`, `proctoring_logs`, `interview_questions`, `personality_assessments`, `placement_probabilities`, `gd_sessions`, `system_logs`, `global_settings`, `interview_slots`, `daily_analytics`, `scheduled_campaigns`.
