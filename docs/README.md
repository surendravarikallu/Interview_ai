# Skillnox AI Documentation Hub

Welcome to the **Skillnox AI Documentation Hub** (`https://skillnoxai.kitaghire.in`). This directory documents the live production architecture, 50-minute `k6` stress-test benchmarks, Cloud LLM migration telemetry, Redis scaling layer, and Career-Ops India job intelligence platform.

---

## Primary Engineering Dossier
- **[ARCHITECTURE_AND_BENCHMARKS.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/ARCHITECTURE_AND_BENCHMARKS.md)**: Complete architecture diagram, 17-table PostgreSQL 18 schema, `EvaluationQueue` retry backoff, Groq/NVIDIA NIM Cloud LLM migration benchmark (30 runs `p50`/`p95` vs. pre-migration local Ollama baseline), `k6` stress-test results (`50 -> 300 -> 700 -> 1,000` VUs + real Cloud run), verified PostgreSQL usage proof, Career-Ops integration inventory, PyTest coverage report, and live deployment specs.
- **[LOAD_TEST_REPORT.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/LOAD_TEST_REPORT.md)**: Dedicated before/after `k6` report comparing pre-fix `30m`, mid `45m`, and final clean 4-worker `50m` soak (`45m` active + `5m` self-drain at `1,000` VUs: `0.000%` error rate, `p99 ≤ 530 ms`, `14,101` scorecards), root causes, code fixes, and caveats.

---

## Documentation Directory

### Architecture, Scaling & Operations
- **[REDIS_AND_SCALING_ARCHITECTURE.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/REDIS_AND_SCALING_ARCHITECTURE.md)**: Dedicated `skillnoxai-redis` Docker container (`127.0.0.1:6382`), fail-open L1+L2 SWR caching, Pub/Sub invalidation, off-thread `worker_threads` PDF parsing, and PostgreSQL 18 tuning.
- **[CAREER_OPS_AND_SCANNER.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/CAREER_OPS_AND_SCANNER.md)**: Curated 67-board India IT Giants, Banking, Top MNCs & Wellfound India Startups job discovery (`3,225` non-archived `scanned_jobs` rows as of `2026-12-17`), OpenAI-compatible `/v1/chat/completions` model wiring, tailored 1-page Chrome PDF CVs, and Admin **`Scan & Refresh Jobs`** (`scan.mjs`).
- **[START_SERVERS.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/START_SERVERS.md)**: PM2 cluster (`skillnoxai-prod` on `:5070`), dual Python AI engines (`:8060` + `:8061`), Docker Redis (`docker-compose.redis.yml`), and zero-downtime `npm run build` + `pm2 reload`.
- **[INTERVIEW_SYSTEM_STATUS.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/INTERVIEW_SYSTEM_STATUS.md)**: Live capabilities matrix, adaptive WebSocket interview loop, and 17-table PostgreSQL schema overview.

### AI Engines & Environment
- **[AI_MODEL_CONNECTION_GUIDE.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/AI_MODEL_CONNECTION_GUIDE.md)**: Dual FastAPI services (`:8060` primary + `:8061` standby), Groq Cloud (`openai/gpt-oss-20b` + Whisper), NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`), and shared Redis `429` cooldown pools (zero local Ollama runtime).
- **[README_AI_MODELS.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/README_AI_MODELS.md)**: Cloud LLM routing, STT/TTS/Vision fallbacks, Placement Predictor, and PyTest / benchmark commands.
- **[CREATE_ENV.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/CREATE_ENV.md)**: Verified `.env` reference (`PORT=5070`, `REDIS_URL`, `PYTHON_AI_SERVICE_URL`, `PYTHON_AI_STANDBY_URL`, `CLOUD_LLM_CONCURRENCY`, `DB_POOL_MAX`).
- **[CONNECTION_FIX.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/CONNECTION_FIX.md)**: Troubleshooting notes for port and AI bridge diagnostics.

### Setup, Security & Design
- **[QUICK_START.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/QUICK_START.md)**: Rapid local setup steps.
- **[README_SETUP.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/README_SETUP.md)**: Full installation guide.
- **[SETUP_INSTRUCTIONS.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/SETUP_INSTRUCTIONS.md)**: Environment verification steps.
- **[TEST_ACCOUNTS.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/TEST_ACCOUNTS.md)**: Seeded developer/admin accounts.
- **[ADMIN_INTERVIEW_CONTROL.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/ADMIN_INTERVIEW_CONTROL.md)**: Slot assignment, campaign scheduling, and emergency interview pause controls.
- **[ROLE_BASED_AUTH.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/ROLE_BASED_AUTH.md)**: JWT + Argon2id/Bcrypt/Scrypt authentication and RBAC middleware.
- **[INTERVIEW_JOIN_FLOW.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/INTERVIEW_JOIN_FLOW.md)**: WebSocket interview lifecycle (`ws` 1012 graceful reconnect, 3-turn adaptive topic progression).
- **[setup-database.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/setup-database.md)**: PostgreSQL 18 (`kitaghire`) configuration & Drizzle ORM schema guide.
- **[design_guidelines.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/design_guidelines.md)**: UI/UX design tokens, fonts, and component guidelines.
