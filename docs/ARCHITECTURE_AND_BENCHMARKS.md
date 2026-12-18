# Skillnox AI — Architecture, Benchmarks & Load-Test Report

Measured **2026-12-17** on the production host. Live site: <https://skillnoxai.kitaghire.in> (`GET /api/health` → `200 healthy`, verified 2026-12-17).
Repo: <https://github.com/surendravarikallu/skillnox_ai> · Upstream Career-Ops: <https://github.com/career-ops-hq/career-ops> (vendored at `9480835ca`).

> **How to read this document.** Every number below was produced by a script in this repo and its raw output is under `load-tests/results/` or `python-ai/benchmarks/` / `python-ai/tests/`. Where a result is unflattering or has a caveat, it is stated next to the number. Do not quote a figure without its caveat.

---

## 1. Architecture

```mermaid
flowchart LR
  U["Students / Admins<br/>React 18 + WebSocket"] --> CF["Cloudflare Tunnel<br/>skillnoxai.kitaghire.in"]
  CF --> EX

  subgraph Node["PM2 cluster, 4 workers (:5070)"]
    EX["Express REST + /ws/interview"]
    EQ["EvaluationQueue<br/>priority sort, 8 concurrent/worker,<br/>3 retries, 5s x attempt backoff,<br/>cap 2000 then load-shed"]
    CO["Career-Ops service<br/>services/career-ops @ 9480835ca<br/>67 curated India boards"]
    BR["AI bridge server/pythonAI.ts<br/>round-robin + 10s unhealthy failover"]
    EX --> EQ --> BR
    EX --> CO -->|"/v1/chat/completions"| BR
  end

  BR --> P1["FastAPI :8060<br/>asyncio.Semaphore(150)"]
  BR --> P2["FastAPI :8061 (standby)<br/>asyncio.Semaphore(150)"]
  P1 & P2 -->|"1. primary"| GQ["Groq: openai/gpt-oss-20b<br/>+ whisper-large-v3-turbo"]
  P1 & P2 -->|"2. on 429 / oversize"| NV["NVIDIA NIM: nemotron-3.5-bolt-e4b"]
  EX & CO --> PG[("PostgreSQL 18 'kitaghire'<br/>17 tables")]
  EX & CO & P1 & P2 <--> RD[("Docker Redis 7 :6382<br/>SWR cache, locks,<br/>shared 429 key cooldowns")]
```

**Notes that matter when describing this system**

* There is **no Python `asyncio.PriorityQueue`**. The priority queue with retry/backoff is the Node `EvaluationQueue` (`server/evaluation-queue.ts`). The Python side uses `asyncio.Semaphore` + `httpx` pools and per-key `429` cooldowns shared through Redis.
* **There is no Ollama fallback in production.** Order is Groq → NVIDIA NIM → fail closed (`RuntimeError`), and Node's queue retries. Ollama (`skillnox-qwen:latest`) is installed on the host but is only used by the one-off benchmark in §2.
* **Schema is 17 tables**, not 13: `sessions, users, resumes, job_descriptions, interviews, proctoring_logs, interview_questions, personality_assessments, placement_probabilities, gd_sessions, system_logs, global_settings, daily_analytics` (13 core) + `scanned_jobs, career_applications, interview_slots, scheduled_campaigns`.

---

## 2. LLM migration benchmark (`python-ai/benchmarks/benchmark_llm_migration.py`)

Host: Intel Core i7-8700 @ 3.20 GHz (6 cores / 12 threads), 31.8 GB RAM, Windows 11. The only GPU is a GeForce GT 710 (2 GB) which Ollama cannot usefully use, so the local runs are CPU-only (`num_gpu=0`).

### 2a. Local baseline — `skillnox-qwen:latest` (qwen2 8.2B, Q4_K_M, 5.0 GB) via Ollama

| Threads | Run 1 | Run 2 | Mean generation speed | Wall time per 100-token reply |
| :--- | :---: | :---: | :---: | :---: |
| 4 (`num_thread=4`) | 3.22 tok/s | 3.11 tok/s | **3.17 tok/s** | 40.1 s, 40.8 s |
| 6 (native) | 3.71 tok/s | 3.78 tok/s | **3.74 tok/s** | 61.6 s, 32.7 s |

Prompt processing added a further 4.4–6.0 s (431 prompt tokens). Only 2 runs per setting were taken (each takes ~40 s), so treat the variance (the first 6-thread run was 61 s) as indicative, not statistical.

> **⚠️ The "~18 tokens/s" figure is NOT reproduced.** With this model on this CPU, measured generation speed is **3.1–3.8 tok/s**. ~18 tok/s is plausible for a much smaller model (≈1–3 B params) but cannot be claimed for `skillnox-qwen:latest` on this machine. Do not put 18 tok/s on a resume or slide unless it is re-measured with the specific model that produced it.

### 2b. Production Cloud path — 30 uncached scorecard runs through the production router

Each run used a unique prompt nonce so the L1/Redis eval caches could not short-circuit the network call. 0 errors. (The router is Groq-primary; the per-call provider was not logged, so these 30 are "production router" timings, not a proven Groq-only number.)

| Path | n | min | mean | **p50** | **p95** | p99 | max |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Production router (Groq `openai/gpt-oss-20b` primary) | 30 | 383 ms | 683 ms | **669 ms** | **976 ms** | 1,110 ms | 1,143 ms |
| NVIDIA NIM direct (`nemotron-3.5-bolt-e4b`) | 10 | 1,133 ms | 1,421 ms | **1,402 ms** | **1,715 ms** | 1,733 ms | 1,738 ms |

**Comparison caveat.** The local run was capped at 100 generated tokens and included ~5 s of prompt evaluation, while the cloud scorecard response length was not capped to match. "40 s vs 0.67 s" (~60×) is therefore an *order-of-magnitude* statement about end-to-end latency for a scorecard-sized reply, not a controlled per-token comparison. Raw data: `python-ai/benchmarks/llm_migration_results.json`.

---

## 3. Load test (`load-tests/`, k6 v0.54.0)

**Flow per virtual user:** login → create interview → start → fetch questions → submit 4 answers with **20–40 s random think time** → `complete` until a scorecard (`overallScore`) is returned.

**Harness.** An isolated Node instance on `:5071` and a mock-LLM FastAPI on `:8062` (`SKILLNOX_MOCK_LLM=1`, 180–420 ms simulated latency), with 2,500 synthetic `@loadtest.skillnox.local` students that are deleted afterwards (verified: 0 remain). Production `:5070` was not used. The `real_cloud_small` run uses the real Groq/NVIDIA pool.

### 3a. Real cloud providers, small load (`real_cloud_small`: 8 VUs, 3 min) — clean

| Metric | Result |
| :--- | :--- |
| Answers acknowledged / scorecards completed | 44 / 12 |
| HTTP 429 / flow errors | **0 / 0.000 %** |
| Answer ack latency p50 / p95 / p99 | 35 ms / 95.7 ms / 250 ms |
| Time to scorecard after last answer p50 / p95 | 2,048 ms / 2,591 ms |
| Node CPU avg / max | 1.6 % / 8.9 % |
| Queue pending (max) / retries / fallbacks | 0 / 0 / 0 |

Python-side AI counters were not captured for this run (the production engines on `:8060` were running the pre-telemetry build). Raw: `k6_real_cloud_small_summary.md`.

### 3b. Pre-Fix 30-minute baseline (`mock_30m`, single worker): **saturated >300 VUs**

Stages: 50 VUs (hold 4 min) → 300 (5 min) → 700 (5 min) → 1,000 (9 min) → drain on a single `:5071` Node worker + single mock `:8062`. Thresholds `ack p95 < 3 s` and `error rate < 10 %` **both failed** (`95.39 %` error rate, `8.5 s` ack `p50`, `21.8 s` ack `p95`, `2,000` queue cap hit, `435` fallbacks, `1,027` pool waiters). Root causes: pure-JS `bcryptjs` stalling the single event loop (`35,011` login fails), $O(N^2)$ `queue.sort()`/`shift()`, serial LLM loops & per-request `/health` probes in `POST /api/interviews`, `10 × 500 ms` poll loops inside `/complete`, and an unthrottled `k6` failure re-login loop (`39,758` iterations).

### 3c. Post-Fix 45-minute & Final Clean 50-minute cluster soak (`mock_50m`, 4 workers): **0.000% errors, all p99 < 550 ms (`1,000` VUs)**

After shipping off-thread `worker_threads` bcrypt + startup warm-up (`server/auth.ts`), $O(\log N)$ binary max-heap `EvaluationQueue` (`server/evaluation-queue.ts`), 1-RTT atomic `UPDATE+JOIN` on `/answer`, cached 15s Python `/health`, `9 × 95 ms` inline `/complete` checks, `keepAliveTimeout = 65s`, typed Drizzle `OrphanSweeper` `lt()`, purging zombie PM2 workers on `:5070`, and stopping the host `git.exe`/`pyrefly` idle CPU storm:

- **Intermediate `mock_45m`** (`45m`): Passed aggregate thresholds (`2.170%` flow error rate, `775 ms` ack `p95`, `12,535` scorecards), exposed a remaining `OrphanSweeper` zombie worker (`356`/`232` `HTTP 400`s) and `keepAliveTimeout` tail (`e2e p99 = 3.75 s`).
- **Final Clean `mock_50m`** (`45m01s` ramp/soak up to `1,000` VUs sustained `16m` + `5m` clean self-drain window, `5,000` accounts, dual mock `:8062/:8063`): All `14,101` VUs drained cleanly by `47m22.1s` with **`0` interrupted iterations**, **`0.000%` flow error rate**, and **all 5 strict `p(99) < 1000 ms` + `rate == 0` thresholds PASSED**:

| Metric | Pre-Fix `mock_30m` (1 worker) | Mid `mock_45m` (4 workers) | Final Clean `mock_50m` (4 workers) |
| :--- | :---: | :---: | :---: |
| Requests (`req/s`) | `70,497` (`38.52/s`) | `119,177` (`43.66/s`) | **`126,909` (`44.65/s`)** |
| Answers acked / scorecards completed | `11,787` / `1,833` | `52,007` / `12,535` | **`56,404` / `14,101`** (`0` interrupted) |
| Flow error rate (`== 0%` target) | `95.390%` ❌ | `2.170%` | **`0.000%`** ✅ |
| Login `p50` / `p95` / `p99` (`< 1 s`) | `668 ms` / `16.8 s` / `48.2 s` ❌ | `47 ms` / `111 ms` / `609 ms` | **`19 ms` / `29 ms` / `38 ms`** ✅ |
| Start interview `p50` / `p95` / `p99` (`< 1 s`) | `10.2 s` / `41.5 s` / `60.5 s` ❌ | `18 ms` / `64 ms` / `1.33 s` | **`5 ms` / `10 ms` / `14 ms`** ✅ |
| Answer ack `p50` / `p95` / `p99` (`< 1 s`) | `8.5 s` / `21.8 s` / `34.6 s` ❌ | `31 ms` / `775 ms` / `2.93 s` | **`4 ms` / `10 ms` / `18 ms`** ✅ |
| Scorecard E2E `p50` / `p95` / `p99` (`< 1 s`) | `20.7 s` / `169.1 s` / `210.5 s` ❌ | `435 ms` / `1.13 s` / `3.75 s` | **`412 ms` / `517 ms` / `530 ms`** ✅ |
| Queue max pending / pool waiters / host CPU | `2,000` / `1,027` / `~99%` | `71` / `348` / `~99%` | **`0` / `0` / `14.0%`** ✅ |

Full tier tables, checks, and caveats are in **[LOAD_TEST_REPORT.md](file:///c:/Users/Admin/Documents/skillnox_ai/docs/LOAD_TEST_REPORT.md)**.

### 3d. Operational note
Run [host_optimize_admin.ps1](file:///c:/Users/Admin/Documents/skillnox_ai/scratch/host_optimize_admin.ps1) in an elevated PowerShell prompt whenever updating host Defender exclusions, and generate external load from a separate host if testing WAN bandwidth or beyond this machine's CPU budget.

---

## 4. Verified production usage (PostgreSQL `kitaghire`, queried 2026-12-17)

| Measure | Value | Range / method |
| :--- | :--- | :--- |
| Registered users | **350** (349 students, 1 admin) | created 2026-05-06 → 2026-08-04 |
| Users who took ≥1 interview | **349** | `interviews.user_id` distinct |
| Interviews created / completed | **364 / 226** | 2026-08-05 → 2026-12-07 |
| Scorecards generated (`overall_score` set) | **227** | |
| Interview questions recorded | 5,430 | |
| Peak day | 208 interviews *created* on 2026-08-16, of which **74 were completed** | created ≠ conducted: batch enrolment inflates "created" |
| Peak concurrent sessions | **16** (2026-08-17 ~09:48 UTC) | derived from `started_at`/`completed_at`; unfinished sessions assumed 15 min — **DB-derived, not from server logs** |
| Resumes uploaded | 70 users | |
| Career-Ops | **147** saved applications from **34** users, 2026-12-04 → 2026-12-17; busiest day 2026-12-09 = 33 applications / 16 users | counts *evaluated/saved jobs* only; feed browsing is not recorded, so "daily users" is a lower bound |
| Cached job catalogue | 3,225 non-archived `scanned_jobs` rows | |

`system_logs` is empty and PM2 request logs were not parsed, so there is **no log-based concurrency figure**; the 16 above is the best available evidence.

---

## 5. Career-Ops integration

* **Upstream:** `career-ops-hq/career-ops` → vendored in `services/career-ops/` (`.career-ops-sync.json`: `9480835ca54ac88475ee01a8b5023cd92c565e5c`, v1.41.0). `global scan-ats-full.mjs` crawling is disabled; `internshala` and `instahyre` providers removed.
* **Files added/changed in this repo:** `server/careerOpsService.ts` (service, curated 67-board roster, scanner, evaluation bridge), `server/careerOpsModules.ts` (ESM loader for upstream modules), `server/routes.ts` (`/api/career-ops/*`), `shared/schema.ts` (`scanned_jobs`, `career_applications`), `client/src/pages/career-ops.tsx`, `client/src/pages/admin-career-ops.tsx`, `client/src/components/AdminJobScanButton.tsx`, `python-ai/services/api_service.py` (`/v1/chat/completions` bridge), generated `services/career-ops/portals.yml` (passes `validate-portals.mjs`, 0 errors/0 warnings).
* **Model wiring:** Career-Ops speaks the OpenAI API. `buildCareerOpsEnv()` sets `OPENAI_BASE_URL` to the local FastAPI (`:8060/v1`), `OPENAI_API_KEY` to the internal service key and `OPENAI_MODEL` to `GROQ_LLM_MODEL` (`openai/gpt-oss-20b`). `callCloudLlmBridge()` does the same in-process. FastAPI routes to Groq, then NVIDIA NIM, with shared Redis cooldowns. No third-party keys are stored per student workspace.

---

## 6. PyTest (`python-ai/tests/`, pytest 9.2.0, Python 3.14.3)

**17 passed, 0 failed.** Coverage over the three modules measured (`models.llm_models`, `services.api_service`, `utils.redis_cache`; 1,860 statements): **45 %** (`llm_models` 41 %, `api_service` 53 %, `redis_cache` 47 %). Most uncovered code is resume/GitHub analysis, STT/TTS and the WebSocket-driven agent paths. Full output: `python-ai/tests/pytest_coverage_report.txt`. LLM calls in the tests are mocked (no cloud quota used).

---

## 7. Deployment

Self-hosted on a single Windows 11 workstation (i7-8700, 6C/12T, 31.8 GB RAM): PM2 cluster `skillnoxai-prod` ×4 (`:5070`), two FastAPI engines (`:8060`, `:8061`), PostgreSQL 18, Docker Redis 7 (`127.0.0.1:6382`), exposed through a Cloudflare Tunnel at `https://skillnoxai.kitaghire.in`. The same host also runs other PM2 apps and development tooling, which is why §3's host CPU was saturated.
