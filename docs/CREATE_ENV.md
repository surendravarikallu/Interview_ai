# Environment Variables & `.env` Setup Guide

## Overview

Skillnox AI loads configuration from `.env` ([server/load-env.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/load-env.ts)) for PostgreSQL, Redis, JWT auth, Groq/NVIDIA Cloud AI pools, Brevo email delivery, and PM2 cluster settings.

---

## Detailed Variable Reference

| Variable Name | Description | Example / Default Value | Required? |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | PostgreSQL 18 connection string (`kitaghire`) | `postgresql://postgres:root@localhost:5432/kitaghire` | **Required** |
| `DB_POOL_MAX` | Max `pg.Pool` connections per Node cluster worker | `20` | Recommended |
| `JWT_SECRET` | Secret (`>=32` chars) for signing JWT session cookies | `64-char hex string` | **Required** |
| `REDIS_URL` | Dedicated Skillnox AI Docker Redis URI | `redis://127.0.0.1:6382` | **Recommended** |
| `REDIS_KEY_PREFIX` | Key namespace prefix in Redis | `skillnoxai:` | Optional (`skillnoxai:`) |
| `PORT` | Express HTTP/WebSocket cluster port | `5070` | Optional (`5070`) |
| `NODE_ENV` | Runtime mode (`development` / `production`) | `production` | Optional |
| `PYTHON_AI_SERVICE_URL` | Primary Python AI FastAPI URL | `http://127.0.0.1:8060` | **Required** |
| `PYTHON_AI_STANDBY_URL` | Standby Python AI FastAPI URL for failover & load-balancing | `http://127.0.0.1:8061` | Recommended |
| `PYTHON_AI_PORT` | Port bound by `python-ai/services/api_service.py` | `8060` (`8061` for standby) | Optional |
| `AI_SERVICE_API_KEY` | Shared `X-API-Key` header between Node, Career-Ops, and Python | `<random-secret>` | **Required** |
| `CLOUD_LLM_CONCURRENCY` | Max concurrent async Cloud HTTP LLM calls per Python worker | `150` | Recommended |
| `GROQ_API_KEYS` | Comma-separated Groq Cloud API keys (`LLM` + `Whisper STT`) | `gsk_...,gsk_...` | **Recommended** |
| `GROQ_LLM_MODEL` | Primary Groq model | `openai/gpt-oss-20b` | Optional |
| `GROQ_STT_MODEL` | Groq Whisper transcription model | `whisper-large-v3-turbo` | Optional |
| `NVIDIA_API_KEYS` | Comma-separated NVIDIA NIM API keys (`LLM` failover + Vision) | `nvapi-...,nvapi-...` | Recommended |
| `NVIDIA_MODEL` | NVIDIA NIM fallback LLM identifier | `nvidia/nemotron-3.5-bolt-e4b` | Optional |
| `BREVO_API_KEYS` / `SMTP_*` | Brevo transactional API keys & SMTP settings (`587`) | `no-reply@kitaghire.in` | Recommended |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | Optional path to local Chrome binary for headless PDF CV export | Auto-detected if omitted | Optional |

---

## Sample `.env` Template (Production Baseline)

```env
# Server & Cluster
PORT=5070
NODE_ENV=production

# Database (PostgreSQL 18)
DATABASE_URL=postgresql://postgres:password@localhost:5432/kitaghire
DB_POOL_MAX=20

# Dedicated Docker Redis (127.0.0.1:6382)
REDIS_URL=redis://127.0.0.1:6382
REDIS_KEY_PREFIX=skillnoxai:

# Auth
JWT_SECRET=replace-with-at-least-32-char-random-secret-key

# Dual Python AI Services
PYTHON_AI_SERVICE_URL=http://127.0.0.1:8060
PYTHON_AI_STANDBY_URL=http://127.0.0.1:8061
AI_SERVICE_API_KEY=replace-with-shared-ai-secret
CLOUD_LLM_CONCURRENCY=150

# Cloud AI Pools (Zero Local Ollama Weights)
GROQ_API_KEYS=gsk_key1,gsk_key2,gsk_key3
GROQ_LLM_MODEL=openai/gpt-oss-20b
GROQ_STT_MODEL=whisper-large-v3-turbo
NVIDIA_API_KEYS=nvapi_key1,nvapi_key2,nvapi_key3
NVIDIA_MODEL=nvidia/nemotron-3.5-bolt-e4b
```

---

## Post-Configuration Verification

```powershell
docker compose -f docker-compose.redis.yml up -d
npm run db:push
npm run check
npm run build
```
