# Skillnox AI Documentation Hub

Welcome to the **Skillnox AI Documentation Hub**. This directory documents the live production architecture, setup, Redis scaling layer, dual Cloud AI engines, and Career-Ops job intelligence platform (`kitaghire` ecosystem).

---

## Documentation Directory

### Architecture, Scaling & Operations
- **[REDIS_AND_SCALING_ARCHITECTURE.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/REDIS_AND_SCALING_ARCHITECTURE.md)**: Dedicated `skillnoxai-redis` Docker container (`127.0.0.1:6382`), fail-open L1+L2 SWR caching, Pub/Sub invalidation, off-thread `worker_threads` PDF parsing, and PostgreSQL 18 tuning.
- **[CAREER_OPS_AND_SCANNER.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/CAREER_OPS_AND_SCANNER.md)**: India-first job discovery (`scanned_jobs`, `career_applications`), tailored 1-page/2-page Chrome PDF CVs, and the Admin Dashboard **`Scan & Refresh Jobs`** (`scan.mjs` + `scan-ats-full.mjs`) pipeline.
- **[START_SERVERS.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/START_SERVERS.md)**: PM2 cluster (`skillnoxai-prod` on `:5070`), dual Python AI engines (`:8060` + `:8061`), Docker Redis (`docker-compose.redis.yml`), and zero-downtime `npm run build` + `pm2 reload`.
- **[INTERVIEW_SYSTEM_STATUS.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/INTERVIEW_SYSTEM_STATUS.md)**: Current live capabilities matrix, adaptive WebSocket interview loop, and 17-table PostgreSQL schema overview.

### AI Engines & Environment
- **[AI_MODEL_CONNECTION_GUIDE.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/AI_MODEL_CONNECTION_GUIDE.md)**: Dual FastAPI services (`:8060` primary + `:8061` standby), Groq Cloud (`openai/gpt-oss-20b` + Whisper), NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`), and shared Redis cooldown pools.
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
- **[design_guidelines.md](file:///C:/Users/Admin/Documents/skillnox_ai/docs/design_guidelines.md)**: UI/UX design tokens, fonts, and component guidelines (see also root `DESIGN.md` & `PRODUCT.md`).
