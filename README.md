# Skillnox AI — Adaptive AI Interview & Career-Ops Job Intelligence Platform

**Live Production Deployment:** [`https://skillnoxai.kitaghire.in`](https://skillnoxai.kitaghire.in)  
**Repository:** [`https://github.com/surendravarikallu/skillnox_ai`](https://github.com/surendravarikallu/skillnox_ai)

Skillnox AI is a high-concurrency campus placement, adaptive AI mock interview, and India-first Career-Ops job discovery & CV tailoring platform built on a **4-worker PM2 Node.js 22 cluster (`:5070`)**, **dual load-balanced Python FastAPI AI microservices (`:8060` & `:8061`)**, **PostgreSQL 18 (`17` tables)**, and **Docker Redis 7 (`:6382`)**.

> **Full Engineering Dossier, Load-Test Report & Benchmarks:** See **[`docs/ARCHITECTURE_AND_BENCHMARKS.md`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/ARCHITECTURE_AND_BENCHMARKS.md)**.

---

## System Architecture

```mermaid
flowchart LR
  subgraph Edge["Public Edge & Client"]
    U["Students & Admins\n(React 18 + WebSocket)"] --> CF["Cloudflare Tunnel\nskillnoxai.kitaghire.in"]
  end

  subgraph NodeCluster["PM2 4-Worker Node.js 22 Cluster (:5070)"]
    CF --> EX["Express REST + /ws/interview"]
    EX --> EQ["EvaluationQueue Worker\n(Priority Sort, Concurrency=8,\n3x Retry @ 5s*attempt Backoff)"]
    EX --> CO["Career-Ops Service\n(services/career-ops @ 9480835ca\n67 Curated India + Wellfound Boards)"]
    EX --> RR["Round-Robin AI Bridge\n(server/pythonAI.ts, 10s Failover)"]
    EQ --> RR
    CO -->|"OpenAI-Compatible\n/v1/chat/completions"| RR
  end

  subgraph PythonAI["Dual FastAPI AI Microservices"]
    RR --> P1["skillnox-ai-engine (:8060)\nasyncio.Semaphore(150)"]
    RR --> P2["skillnox-ai-engine-standby (:8061)\nasyncio.Semaphore(150)"]
  end

  subgraph CloudPools["Cloud LLM & Speech Pools (Zero Local Ollama Runtime)"]
    P1 & P2 -->|"1. Primary LLM & STT"| GQ["Groq Cloud Pool\nopenai/gpt-oss-20b +\nwhisper-large-v3-turbo"]
    P1 & P2 -->|"2. Failover / High-Context"| NV["NVIDIA NIM Pool\nnvidia/nemotron-3.5-bolt-e4b"]
  end

  subgraph DataLayer["State, Cache & Persistence"]
    EX & CO --> PG[("PostgreSQL 18 (kitaghire)\n17 Drizzle Tables")]
    EX & CO & P1 & P2 <--> RD[("Docker Redis 7 (:6382)\nL1+L2 SWR, Distributed Locks,\nShared 429 Key Cooldowns")]
  end
```

---

## Key Capabilities

1. **Adaptive Live AI Interviews (`/ws/interview` & REST):**
   - Multi-round Technical, HR, Behavioral, Coding, System Design, and Company-specific placement simulations.
   - Real-time adaptive Socratic follow-ups capped at **3 turns per topic** with automatic struggle/skip topic advancement, proctoring forensic telemetry (`proctoring_logs`), and Brevo automated scorecard emails.
   - Managed background **`EvaluationQueue`** (`MAX_QUEUE_SIZE=2000`, $O(\log N)$ binary max-heap, `CONCURRENT_LIMIT=8`, `MAX_RETRIES=3`, `RETRY_BACKOFF_MS=5000` stepped backoff) + off-thread `worker_threads` bcrypt login pool (`mock_50m` 4-worker `k6` stress test passed `1,000` VUs at `0.000%` error rate, `ack p99 = 18 ms`, `scorecard E2E p99 = 530 ms`, `14,101` scorecards — see [LOAD_TEST_REPORT.md](file:///c:/Users/Admin/Documents/skillnox_ai/docs/LOAD_TEST_REPORT.md)).
2. **Dual Cloud AI Pool (Zero Local Ollama Overhead):**
   - Local Ollama runtime inference and fallback were removed from production (no local model is loaded in RAM). One-off benchmark on this i7-8700 CPU with the 8.2B `skillnox-qwen` model measured **3.1–3.8 tokens/s (~40 s for a 100-token reply)** vs **669 ms p50 / 976 ms p95** for a production Cloud scorecard call (30 runs) — an order-of-magnitude end-to-end comparison, not a controlled per-token one. See `docs/ARCHITECTURE_AND_BENCHMARKS.md` §2.
   - **Primary LLM:** Groq Cloud (`openai/gpt-oss-20b`, multi-key rotation, `reasoning_effort: "low"`).
   - **Secondary Failover LLM:** NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`, multi-key rotation) with shared Redis `429` `Retry-After` cooldown tracking across `:8060` and `:8061`.
   - **Speech & Vision:** Groq Cloud Whisper (`whisper-large-v3-turbo`) with `Faster-Whisper` fallback; Edge-TTS; NVIDIA Vision + `HSEmotion` composure scoring.
3. **Career-Ops India Job Intelligence & 1-Page CV Tailoring (`/career-ops` & `/admin/career-ops`):**
   - Synced with upstream [`career-ops-hq/career-ops`](https://github.com/career-ops-hq/career-ops) (`9480835ca`), wired through FastAPI's OpenAI-compatible `/v1/chat/completions` bridge.
   - Strictly curated **67 India IT Giants, Banking/Financial Sector, Top MNCs, and Wellfound India Startups** boards (`3,225` non-archived India roles cached in PostgreSQL as of 2026-12-17 + Redis SWR; global crawl, Internshala, and Instahyre disabled/removed).
   - One-click A–F JD fit evaluation and headless Chrome 1-page / 2-page PDF CV generation.
4. **Off-Thread PDF Resume Parsing & Redis Scaling Layer:**
   - Dedicated `worker_threads` PDF/DOCX extraction (`pdf-parse`, `pdfjs-dist`, `mammoth`) keeping the Express event loop unblocked under concurrent student uploads.
   - Two-tier L1 worker memory + L2 Docker Redis (`127.0.0.1:6382`) SWR caching with Pub/Sub cross-worker cache invalidation.

---

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite 6, TailwindCSS, Radix/shadcn UI, TanStack Query v5, Wouter
- **Backend Cluster:** Node.js 22, Express 4, `ws` WebSockets, Drizzle ORM, `pg.Pool`, `ioredis` 6, Argon2id / Bcrypt JWT httpOnly Auth, PM2 Cluster (4 instances on `:5070`)
- **AI Microservices:** Python 3.14, FastAPI, Uvicorn, `httpx` async connection pools, `redis.asyncio`, Scikit-Learn, Faster-Whisper, Librosa
- **Database & Infra:** PostgreSQL 18 (`kitaghire`), Docker `redis:7-alpine` (`:6382`), Cloudflare Tunnel (`cloudflared`), `k6 v0.54.0`, `pytest 9.2.0`

---

## Quick Start & Verification

```powershell
# 1. Start Dedicated Redis Container (:6382)
docker compose -f docker-compose.redis.yml up -d

# 2. Typecheck & Build Zero-Downtime Production Bundle
npm run check
npm run build

# 3. Start / Zero-Downtime Reload PM2 Cluster (:5070, :8060, :8061)
pm2 reload ecosystem.config.cjs --only skillnoxai-prod --update-env

# 4. Run PyTest Suite + Coverage (17 tests)
cd python-ai
python -m pytest tests -v --cov=models.llm_models --cov=services.api_service --cov=utils.redis_cache --cov-report=term-missing
cd ..

# 5. Run LLM Migration Benchmark & k6 Stress Suite
python -u python-ai/benchmarks/benchmark_llm_migration.py
powershell -ExecutionPolicy Bypass -File .\load-tests\run-stress-suite.ps1
```

---

## Documentation Index ([`docs/`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/README.md))

- **[`docs/ARCHITECTURE_AND_BENCHMARKS.md`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/ARCHITECTURE_AND_BENCHMARKS.md)** — Master architecture, 17-table schema, LLM migration benchmark, 30-min `k6` stress-test report, DB usage proof, Career-Ops file inventory, PyTest coverage, and deployment specs.
- **[`docs/AI_MODEL_CONNECTION_GUIDE.md`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/AI_MODEL_CONNECTION_GUIDE.md)** & **[`docs/README_AI_MODELS.md`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/README_AI_MODELS.md)** — Dual FastAPI `:8060`/`:8061` routing, Groq + NVIDIA NIM key pools, and Redis `429` cooldowns.
- **[`docs/CAREER_OPS_AND_SCANNER.md`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/CAREER_OPS_AND_SCANNER.md)** — 67-board India IT/Banking/MNC & Wellfound scanner + `/v1/chat/completions` bridge.
- **[`docs/REDIS_AND_SCALING_ARCHITECTURE.md`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/REDIS_AND_SCALING_ARCHITECTURE.md)** — L1+L2 SWR cache, distributed locks, and PostgreSQL 18 tuning.
- **[`docs/START_SERVERS.md`](file:///c:/Users/Admin/Documents/skillnox_ai/docs/START_SERVERS.md)** — PM2 cluster startup and zero-downtime reload procedures.
