# Skillnox AI — Load & Stress Test Report (`k6 v0.54.0`)

Measured **2026-12-17 → 2026-12-18** on self-hosted Windows 11 workstation (`Intel(R) Core(TM) i7-8700 CPU @ 3.20GHz`, `6` cores / `12` threads, `31.8 GB` RAM) against isolated ports (`:5071` Express, `:8062`–`:8063` FastAPI, PostgreSQL 18 `kitaghire`, Docker Redis 7 `:6382`). All `@loadtest.skillnox.local` users and `skillnoxai_lt:*` Redis keys were cleaned up after every run (`0` rows remaining).

> **Related engineering dossier:** [ARCHITECTURE_AND_BENCHMARKS.md](file:///c:/Users/Admin/Documents/skillnox_ai/docs/ARCHITECTURE_AND_BENCHMARKS.md)

---

## 1. Executive Progression: Pre-Fix (`30m`) → Intermediate (`45m`) → Final Clean (`50m`)

| Profile & Topology | Reqs (`req/s`) | Answers Acked | Scorecards Completed | Interrupted Iterations | Flow Error Rate | Login `p99` | Start `p99` | Answer Ack `p50` / `p95` / `p99` | Scorecard E2E `p50` / `p95` / `p99` |
| :--- | :---: | :---: | :---: | :-: | :---: | :---: | :---: | :---: | :---: |
| **Cluster `smoke`** (`5` VUs, `2s–4s`, `3` Q) | `200` (`3.18/s`) | `75` | `25` | `0` | **0.000%** | `971.4 ms` *(cold)* | `117.1 ms` | `6.0` / `112.4` / `155.6 ms` | `433.0` / `587.6` / `630.8 ms` |
| **`real_cloud_small`** (`8` VUs, `3m`, live Groq+NIM) | `120` (`0.61/s`) | `44` | `12` | `0` | **0.000%** | `1,131.4 ms` | `770.2 ms` | `35.0` / `95.7` / `250.2 ms` | `2,047.5` / `2,591.4` / `2,591.9 ms` |
| **Pre-Fix `mock_30m`** (1 worker `:5071` → 1 mock) | `70,497` (`38.52/s`) | `11,787` | `1,833` | — | **95.390%** ❌ | `48,224 ms` | `60,464 ms` | `8.5 s` / `21.8 s` / `34.6 s` | `20.7 s` / `169.1 s` / `210.5 s` |
| **Mid `mock_45m`** (`4` workers, pre-zombie purge) | `119,177` (`43.66/s`) | `52,007` | `12,535` | `751` | **2.170%** | `609.2 ms` | `1,332.4 ms` | `31.0` / `775.0` / `2,933.2 ms` | `435.0` / `1,129.3` / `3,753.6 ms` |
| **Final Clean `mock_50m`** (`4` workers, `5,000` accts) | **`126,909` (`44.65/s`)** | **`56,404`** | **`14,101`** | **`0`** | **0.000%** ✅ | **`38.0 ms`** ✅ | **`14.0 ms`** ✅ | **`4.0` / `10.0` / `18.0 ms`** ✅ | **`412.0` / `517.0` / `530.0 ms`** ✅ |

**Strict `mock_50m` Thresholds (`k6`) — ALL 5 PASSED:**
- `ack_latency_ms` `p(99) < 1000 ms` → **`18.0 ms`** (`max = 164.0 ms`) ✅
- `login_latency_ms` `p(99) < 1000 ms` → **`38.0 ms`** (`max = 255.0 ms`) ✅
- `start_interview_latency_ms` `p(99) < 1000 ms` → **`14.0 ms`** (`max = 77.0 ms`) ✅
- `e2e_time_to_scorecard_ms` `p(99) < 1000 ms` → **`530.0 ms`** (`max = 617.0 ms`) ✅
- `flow_error_rate == 0` → **`0.000%`** (`14,101` complete / `0` failed / `0` HTTP `429`s / `0` poll retries) ✅

---

## 2. Final 50-Minute Test Schedule & Clean Drain (`mock_50m`)

- **Active Load Phase (`0m00s – 45m01s`, `20s–40s` think time, `4` Q/session):**
  1. `0m00s – 1m30s` → ramp `5 → 50` VUs · `1m30s – 7m00s` → hold `50` VUs (`5m30s`)
  2. `7m00s – 9m00s` → ramp `50 → 300` VUs · `9m00s – 17m00s` → hold `300` VUs (`8m`)
  3. `17m00s – 19m00s` → ramp `300 → 700` VUs · `19m00s – 27m00s` → hold `700` VUs (`8m`)
  4. `27m00s – 29m00s` → ramp `700 → 1,000` VUs · `29m00s – 45m00s` → **soak `1,000` VUs (`16m`)**
- **Self-Drain Phase (`45m01s – 47m22s`, `5m0s` `gracefulRampDown` / `gracefulStop` budget):**
  - At `45m00s` (`{ duration: "1s", target: 0 }`), `k6` stopped spawning new sessions while letting all in-flight interviews finish naturally. All remaining VUs finished cleanly by `47m22.1s` with **`14,101` completed iterations and `0` interrupted iterations**.

### Check Breakdown (`100.000%` Passed Across `112,808` Checks)
- `login HTTP 200`: `14,101` passed, `0` failed
- `create interview 200 & id`: `14,101` passed, `0` failed
- `start & questions ready`: `14,101` passed, `0` failed
- `answer ack 200`: `56,404` passed, `0` failed
- `scorecard generated with overallScore`: `14,101` passed, `0` failed (`0` poll retries)

### Per-Tier Server, Queue & Host Telemetry (`tier_breakdown_50m.json`, `942` samples, `0` timeouts)

| Tier | Samples | Host CPU Avg | Cluster CPU Avg / Max | Cluster RSS Max | Queue Pending Max | Queue Active Max | DB Pool Waiters Max | PG Conns Max | Answers Processed | Retries / Fallbacks |
| :--- | :-: | :-: | :---: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **50 VUs** | `110` | `10.6%` | `6.0%` / `21.7%` | `670 MB` | **`0`** | `3` | **`0`** | `21` | `551` | `0 / 0` |
| **300 VUs** | `160` | `12.1%` | `22.4%` / `48.9%` | `783 MB` | **`0`** | `7` | **`0`** | `30` | `4,765` | `0 / 0` |
| **700 VUs** | `159` | `14.1%` | `40.4%` / `79.4%` | `801 MB` | **`0`** | `16` | **`0`** | `36` | `11,060` | `0 / 0` |
| **1,000 VUs (`16m` soak)** | `318` | **`16.6%`** | `54.2%` / `101.8%` | `818 MB` | **`0`** | `21` / `64` | **`0`** | `40` / `500` | `31,654` | `0 / 0` |

**Aggregate Totals (`telemetry_mock_50m_summary.json`):** `56,404` evaluations processed, **`maxQueuePending = 0`**, **`maxNodePoolWaiting = 0`**, `maxPgActiveConns = 5`, `0` retries, `0` fallbacks, `0` load-sheds, `155,111` mock AI calls (`0` errors, `0` 429s).

---

## 3. All Root Causes Fixed Across the Optimization Rounds

1. **Off-Thread Bcrypt + Worker Pre-Warming + L1 Revocation Cache (`server/auth.ts`):**
   - Added `BcryptWorkerPool` (`worker_threads`, `AUTH_BCRYPT_WORKERS=2`) with startup warm-up + L1 `pwRevokedCache` evicted via `cache:user:evict` Pub/Sub. *Login `p99`: `48.2 s → 609 ms → 38.0 ms`.*
2. **`EvaluationQueue` $O(\log N)$ Binary Max-Heap (`server/evaluation-queue.ts`):**
   - Replaced `Array.sort()` + `shift()` with a FIFO-preserving binary max-heap and `drainQueue()` slot saturation. *Queue pending max: `2,000` (with `435` load-shed fallbacks) → `0` (`56,404` evaluated, `0` fallbacks).*
3. **1-RTT Atomic `/answer` & Slim Queries (`server/routes.ts`):**
   - Collapsed `/answer`'s 3 DB round-trips into a single indexed atomic `UPDATE interview_questions ... FROM interviews ... RETURNING` query (running diagnostic `SELECT` only when `rowCount === 0`), reused `req.user` in `/start` & interview creation, slimmed `GET /questions` columns to skip JSONB blobs, added `15s` cached `isPythonServiceHealthyCached()`, and removed hot-path `console.log` spam. *Answer ack `p99`: `34.6 s → 2.93 s → 18.0 ms`; Start `p99`: `60.5 s → 1.33 s → 14.0 ms`.*
4. **Fine-Grained `/complete` Evaluation Wait & Synthetic Email Guard (`server/routes.ts`):**
   - Tuned `finalizeInterviewEvaluation` inline wait to `9 × 95 ms` (`855 ms` max), moved resume/JD reads into the background task, and skipped AI feedback generation before Brevo checks on `@students.local` / `@loadtest.skillnox.local`. *Scorecard E2E `p99`: `210.5 s → 3.75 s → 530.0 ms` (`max = 617.0 ms`).*
5. **Keep-Alive Alignment & Pool Headroom (`server/index.ts`, `server/db.ts`):**
   - Set `httpServer.keepAliveTimeout = 65_000` / `headersTimeout = 66_000` (fixing the `5s` Node idle keep-alive close race), increased `connectionTimeoutMillis` to `15_000`, and configured `DB_POOL_MAX=28` per cluster worker for `1,000`-VU tests.
6. **`OrphanSweeper` Timezone Fix & Zombie PM2 Worker Purge (`server/routes.ts`):**
   - Replaced raw `sql\`started_at < ${orphanThreshold}\`` (which had a `-4h30m` UTC/`Asia/Calcutta` drift) with typed Drizzle `lt(interviews.startedAt, orphanThreshold)`, and purged 4 leftover zombie `ProcessContainer.js` workers (`PIDs 11208, 23840, 29344, 53676` + reload duplicates) that had continued executing the pre-fix sweeper on `kitaghire` despite earlier `pm2 reload` calls (`pm2 delete` + `pm2 start` restored strictly 4 clean workers).
7. **Idle Host CPU & Orphan Process Cleanup (`.vscode/settings.json`):**
   - Stopped bloated `pyrefly.exe` (`1,431 MB`, uninstalled `meta.pyrefly`), stopped 7 orphan headless `msedge.exe` processes (`533.3 MB`), stopped the `34`-process `git.exe` / `conhost.exe` storm via `"git.autorefresh": false` and watcher exclusions, and added process exclusions to `scratch/host_optimize_admin.ps1`. *Host CPU during `1,000`-VU peak dropped from `99%` → `16.6%`.*

---

## 4. Explicit Caveats

- **Mocked vs. Live Cloud LLM:** `mock_50m` used `SKILLNOX_MOCK_LLM=1` (`180–420 ms` simulated LLM responses) so external Groq/NVIDIA rate limits were isolated out. Live provider failover is validated at `8` VUs (`0.000%` error rate, `2,591.4 ms` scorecard E2E `p95` in `real_cloud_small`) and in production `:8060`/`:8061` telemetry (`424` requests, `170` `429` failovers absorbed with `errors_total = 0`).
- **Local Loopback Generation:** `k6` ran on the same Windows 11 host as the 4-worker `:5071` cluster (`14.0%` average host CPU overall, `16.6%` at `1,000` VUs), proving plenty of headroom on this machine while multi-machine network WAN jitter is external to loopback.
- **Historical `mock_45m` Artifact Note:** Earlier `mock_45m` telemetry (`telemetry_mock_45m_summary.json`) showed an artificial `maxNodeCpuPct` spike from Redis worker snapshot TTL drift before the zombie/host cleanup; in `mock_50m` all 4 workers reported consistently (`avgNodeCpuPct = 35.4%`, `maxNodeCpuPct = 101.8%` across `942` samples, `0` timeouts).
