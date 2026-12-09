# AI Model Connection Guide

## Production Architecture Overview

Skillnox AI separates its **Node.js/Express** cluster (`skillnoxai-prod` on port `5070`) from **two load-balanced Python FastAPI AI instances** (`skillnox-ai-engine` on port `8060` and `skillnox-ai-engine-standby` on port `8061`). Both Python services share rate-limit state and evaluation caches through the dedicated `skillnoxai-redis` container (`127.0.0.1:6382`).

```
┌───────────────────────────┐         ┌──────────────────────────────────────┐
│    Client (React / WS)    │         │  skillnoxai-prod (4x PM2 Cluster)    │
│    https / localhost:5070 │ ──────> │  server/pythonAI.ts (Round-Robin)    │
└───────────────────────────┘         └─────────┬──────────────────┬─────────┘
                                                │                  │
                              127.0.0.1:8060    ▼                  ▼  127.0.0.1:8061
                                   ┌───────────────────┐  ┌───────────────────┐
                                   │ skillnox-ai-engine│  │  ai-engine-standby│
                                   │   FastAPI + Cloud │  │  FastAPI + Cloud  │
                                   └─────────┬─────────┘  └─────────┬─────────┘
                                             └──────────┬───────────┘
                                                        ▼
                                     ┌─────────────────────────────────────┐
                                     │ Groq Cloud Pool + NVIDIA NIM Pool   │
                                     │ Coordinated via skillnoxai-redis    │
                                     └─────────────────────────────────────┘
```

---

## Cloud LLM & Multimodal Routing (Zero Local Ollama RAM Overhead)

Skillnox AI does **not** load local LLM weights or require an Ollama daemon in production RAM. All generation and transcription run over async `httpx` cloud pools (`CLOUD_LLM_CONCURRENCY=150` per Python worker, `httpx.Limits(max_keepalive_connections=120, max_connections=250)`):

1. **Primary Cloud LLM — Groq Cloud (`openai/gpt-oss-20b`):**
   - Configured via `GROQ_API_KEYS` (multi-key round-robin pool) and `GROQ_LLM_MODEL`.
   - `reasoning_effort: "low"` is enabled for low-latency JSON interview evaluation, resume analysis, and Career-Ops prompts.
2. **Secondary Cloud LLM — NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`):**
   - Configured via `NVIDIA_API_KEYS` / `NVIDIA_API_KEY` and `NVIDIA_MODEL`.
   - Automatically takes over when all Groq keys hit `429` or payloads exceed Groq request limits.
3. **Shared Redis `429` Cooldown Tracking ([python-ai/utils/redis_cache.py](file:///C:/Users/Admin/Documents/skillnox_ai/python-ai/utils/redis_cache.py)):**
   - Whenever any key returns HTTP `429`, its SHA fingerprint is marked in Redis (`skillnoxai:ai:cooldown:{provider}:{hash}`) for the `Retry-After` duration (default `8s–10s`).
   - Both `:8060` and `:8061` check cooldowns in a single `MGET` round trip and skip saturated keys in `0ms`.
4. **Shared Evaluation & ATS Caches:**
   - `ai:resume:{sha256}` (`24h` TTL) and `ai:eval:{sha256}` (`10m` TTL) mirror `resume_eval_cache` and `eval_cache` in Redis so both Python engines reuse identical cached results.
5. **Speech-to-Text & Text-to-Speech:**
   - **STT:** Groq Cloud Whisper (`whisper-large-v3-turbo`) with automatic failover to local `Faster-Whisper` (`_local_stt_semaphore = Semaphore(2)`).
   - **TTS:** Edge-TTS / NVIDIA NIM audio synthesis.
6. **Deterministic Node Fallbacks:**
   - Interview question generation falls back to `COMPANY_QUESTION_BANK` ([server/company-questions.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/company-questions.ts)).
   - Resume ATS scoring falls back to `buildLocalFallbackResumeAnalysis` ([server/routes.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/routes.ts)) so valid PDFs/DOCX uploads never save `Score=0` even under upstream cloud saturation.

---

## Round-Robin Failover in Node (`server/pythonAI.ts`)

- [server/pythonAI.ts](file:///C:/Users/Admin/Documents/skillnox_ai/server/pythonAI.ts) alternates requests across `PYTHON_AI_SERVICE_URL` (`http://127.0.0.1:8060`) and `PYTHON_AI_STANDBY_URL` (`http://127.0.0.1:8061`).
- On `502`/`503`/`504`, `ECONNREFUSED`, `ECONNRESET`, or timeout, the failing upstream is marked unhealthy locally for `10s` (`_unhealthyPythonUntil`) and the request immediately fails over to the surviving Python instance.

---

## Verification & Health Endpoints

- **Primary Engine Health:** `http://127.0.0.1:8060/health`
- **Standby Engine Health:** `http://127.0.0.1:8061/health`
- **Node Web Status Page:** `http://127.0.0.1:5070/ai-status` (`GET /api/ai/health`)
- **Syntax Compile Check:** `python -m py_compile python-ai/services/api_service.py python-ai/models/llm_models.py python-ai/utils/redis_cache.py`
