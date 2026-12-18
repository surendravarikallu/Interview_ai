# AI Models & Cloud LLM Architecture Guide

## Overview

Skillnox AI operates a **100% Cloud-pooled AI microservice tier** residing in [`python-ai/`](file:///c:/Users/Admin/Documents/skillnox_ai/python-ai). Local Ollama runtime inference and fallback were **completely removed** from production so zero local model weights occupy server RAM/VRAM; all LLM, STT, Vision, and Career-Ops generation traffic routes through two load-balanced FastAPI instances (`:8060` primary + `:8061` standby) backed by Groq Cloud and NVIDIA NIM pools coordinated via Docker Redis (`127.0.0.1:6382`).

---

## Production AI Pipeline Architecture

```
                               ┌──────────────────────────────────────┐
                               │  Node.js PM2 Cluster (:5070, 4x)     │
                               │  server/pythonAI.ts (Round-Robin)    │
                               │  + EvaluationQueue (Concurrency=8)   │
                               └──────────┬──────────────────┬────────┘
                            127.0.0.1:8060│                  │127.0.0.1:8061
                                          ▼                  ▼
                               ┌──────────────────┐ ┌──────────────────┐
                               │skillnox-ai-engine│ │ai-engine-standby │
                               │ FastAPI + httpx  │ │ FastAPI + httpx  │
                               │  Semaphore(150)  │ │  Semaphore(150)  │
                               └──────────┬───────┘ └────────┬─────────┘
                                          └─────────┬────────┘
                                                    ▼
              ┌───────────────────────┬─────────────┼─────────────┬──────────────────────┐
              ▼                       ▼             ▼             ▼                      ▼
     ┌─────────────────┐     ┌──────────────┐ ┌───────────┐ ┌───────────────┐    ┌──────────────┐
     │ 1. Groq Cloud   │     │ 2. NVIDIA NIM│ │ Groq STT  │ │ Vision & TTS  │    │ Placement    │
     │ gpt-oss-20b     │────>│ nemotron-3.5 │ │ Whisper   │ │ NVIDIA Vision │    │ Predictor    │
     │ (3-Key Pool)    │ 429 │ -bolt-e4b    │ │ v3-turbo  │ │ + Edge-TTS    │    │ (Scikit-Learn│
     └─────────────────┘     └──────────────┘ └─────┬─────┘ └───────┬───────┘    │  30/60/90d)  │
                                                    │ Failover      │ Fallback   └──────────────┘
                                                    ▼               ▼
                                             ┌──────────────┐ ┌──────────────┐
                                             │Faster-Whisper│ │  HSEmotion   │
                                             │ Local (Sem=2)│ │ OpenCV Haar  │
                                             └──────────────┘ └──────────────┘
```

---

## Active Production Models Breakdown

### 1. Primary & Failover Cloud LLMs ([`python-ai/models/llm_models.py`](file:///c:/Users/Admin/Documents/skillnox_ai/python-ai/models/llm_models.py))
- **Primary Engine — Groq Cloud (`openai/gpt-oss-20b`):**
  - Round-robin across `GROQ_API_KEYS` with `reasoning_effort: "low"` for sub-second scorecard evaluation (`p50 = 669.4 ms`, `p95 = 975.7 ms` across 30 uncached benchmark runs).
- **Secondary Failover Engine — NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`):**
  - Round-robin across `NVIDIA_API_KEYS` (`https://integrate.api.nvidia.com/v1/chat/completions`, `p50 = 1,401.5 ms`, `p95 = 1,715.2 ms`).
  - Automatically handles Groq HTTP `429` rate limits and oversized Career-Ops / resume prompts (`413`/`422`).
- **Shared Redis `429` Cooldown Pool ([`python-ai/utils/redis_cache.py`](file:///c:/Users/Admin/Documents/skillnox_ai/python-ai/utils/redis_cache.py)):**
  - Any key returning `429` is marked in Redis (`skillnoxai:ai:cooldown:{provider}:{sha12}`) for its `Retry-After` duration so both `:8060` and `:8061` bypass cooling keys in `0 ms`.
- **Fail-Closed Policy (No Local Ollama Fallback):**
  - If all Groq and NVIDIA keys are simultaneously exhausted, the Python router raises a fast `RuntimeError` so Node's `EvaluationQueue` schedules a bounded retry (`3` attempts, `5s * attempt` backoff) rather than stalling CPU RAM on a local `8.2B` (`Q4_K_M`) GGUF model (`3.17–3.74 tokens/s` / `~40s` per scorecard on CPU).

### 2. Career-Ops OpenAI-Compatible Gateway (`/v1/chat/completions`)
- Exposed in [`python-ai/services/api_service.py`](file:///c:/Users/Admin/Documents/skillnox_ai/python-ai/services/api_service.py) (supports `Bearer` and `X-API-Key` internal auth plus SSE streaming).
- Consumed by [`server/careerOpsService.ts`](file:///c:/Users/Admin/Documents/skillnox_ai/server/careerOpsService.ts) (`buildCareerOpsEnv` + `callCloudLlmBridge`) for A–F job-fit scoring, resume gap analysis, and 1-page/2-page tailored CV generation.

### 3. Speech-to-Text (STT) & Text-to-Speech (TTS)
- **Primary STT:** Groq Cloud Whisper (`whisper-large-v3-turbo`) with multi-key rotation.
- **Local STT Fallback:** `Faster-Whisper` (`_local_stt_semaphores`, `Semaphore(2)`).
- **TTS & Acoustic Features:** `Edge-TTS` / NVIDIA TTS + `Librosa` pitch, pause, and pace extraction.

### 4. Facial Composure & Placement Probability
- **Vision:** NVIDIA Vision API (`meta/llama-3.2-11b-vision-instruct`) with `HSEmotion` + OpenCV fallback (capped at `Semaphore(6)`, `5 MB` upload guard).
- **Placement Predictor:** Scikit-Learn classifier predicting 30-, 60-, and 90-day placement probability from resume, JD match, technical, HR, GD, and communication metrics.

---

## Testing & Benchmarking Commands

```powershell
# Run the 17-test PyTest suite + coverage report
cd python-ai
python -m pytest tests -v --cov=models.llm_models --cov=services.api_service --cov=utils.redis_cache --cov-report=term-missing

# Run the Ollama historical baseline vs. 30-run Cloud scorecard benchmark
cd ..
python -u python-ai/benchmarks/benchmark_llm_migration.py
```
