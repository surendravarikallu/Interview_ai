# Server Startup, PM2 Cluster & Zero-Downtime Deployment

## Overview

In production, Skillnox AI runs four coordinated local runtime layers on Windows:

1. **`skillnoxai-redis` (Docker, `127.0.0.1:6382`)** via [docker-compose.redis.yml](file:///C:/Users/Admin/Documents/skillnox_ai/docker-compose.redis.yml)
2. **PostgreSQL 18 (`127.0.0.1:5432`)** (`kitaghire` database shared with other KITS portal apps)
3. **`skillnox-ai-engine` (`:8060`) & `skillnox-ai-engine-standby` (`:8061`)** (Python FastAPI AI engines via PM2)
4. **`skillnoxai-prod` (`:5070`)** (4-instance Express + React cluster via PM2, serving API, WebSocket interviews, and Career-Ops)

---

## Step 1: Start Dedicated Redis Container

```powershell
cd C:\Users\Admin\Documents\skillnox_ai
docker compose -f docker-compose.redis.yml up -d
docker exec skillnoxai-redis redis-cli ping
# Expected: PONG
```

---

## Step 2: Build Production Bundle (Zero-Downtime Staging)

[script/build.ts](file:///C:/Users/Admin/Documents/skillnox_ai/script/build.ts) builds Vite client assets and the bundled Node server (`dist_staging/index.cjs`) into a staging folder first, then swaps assets safely into `dist/` without breaking live requests:

```powershell
npm run check
npm run build
```

---

## Step 3: Start or Reload via PM2 (`ecosystem.config.cjs`)

[ecosystem.config.cjs](file:///C:/Users/Admin/Documents/skillnox_ai/ecosystem.config.cjs) defines:
- `skillnoxai-prod`: `script: 'dist/index.cjs'`, `instances: 4`, `exec_mode: 'cluster'`, `PORT: 5070`, `wait_ready: true`, `listen_timeout: 15000`, `kill_timeout: 12000`, `shutdown_with_message: true`
- `skillnox-ai-engine`: `PYTHON_AI_PORT: 8060`, `CLOUD_LLM_CONCURRENCY: 150`
- `skillnox-ai-engine-standby`: `PYTHON_AI_PORT: 8061`, `CLOUD_LLM_CONCURRENCY: 150`

### Zero-Downtime Rolling Reload (When Live Students Are Active)
```powershell
# Roll Node workers one-by-one cleanly (sends IPC 'shutdown', triggers gracefulShutdown + closeAllConnections fallback)
pm2 reload ecosystem.config.cjs --only skillnoxai-prod --update-env

# Stagger Python restarts by ~20s so one engine stays online during FastAPI cold import
pm2 restart ecosystem.config.cjs --only skillnox-ai-engine --update-env
Start-Sleep -Seconds 20
pm2 restart ecosystem.config.cjs --only skillnox-ai-engine-standby --update-env
```

### Reset Counters & Persist Process List
```powershell
pm2 reset all
pm2 save
pm2 status
```

---

## Development Mode (Single-Node)

```powershell
# Terminal 1: Python AI Service (:8060)
cd python-ai
python services/api_service.py

# Terminal 2: Express + Vite Dev Server (:5070)
npm run dev
```

---

## Verification Endpoints

- **Web & API:** `http://127.0.0.1:5070/`
- **Python AI Primary:** `http://127.0.0.1:8060/health`
- **Python AI Standby:** `http://127.0.0.1:8061/health`
- **Redis Cache:** `docker exec skillnoxai-redis redis-cli ping`
