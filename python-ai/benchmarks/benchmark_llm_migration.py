"""
Skillnox AI — LLM Migration Benchmark
1. Pre-migration local CPU baseline via Ollama (`skillnox-qwen:latest`, 4-core thread cap & native 6-core i7-8700)
   with immediate `keep_alive: 0` unload so zero RAM remains occupied after measurement.
2. Production Cloud LLM scorecard timings across 30 live runs (p50, p95, p99, tokens/s):
   - Primary Pool: Groq Cloud (`openai/gpt-oss-20b`)
   - Secondary Failover Pool: NVIDIA NIM (`nvidia/nemotron-3.5-bolt-e4b`)
"""

import asyncio
import json
import os
import platform
import statistics
import subprocess
import sys
import time
from pathlib import Path
import httpx
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
PYTHON_AI_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PYTHON_AI_DIR))
load_dotenv(ROOT_DIR / ".env")

from models.llm_models import OllamaLLM

SCORECARD_CASES = [
    ("Explain how PostgreSQL MVCC handles concurrent reads and writes without read locks.",
     "PostgreSQL uses Multi-Version Concurrency Control where each write creates a new tuple version stamped with xmin and xmax transaction IDs. Readers see a consistent snapshot based on active transactions, so readers never block writers and writers never block readers."),
    ("How would you prevent cache stampedes when a hot Redis key expires under 1,000 concurrent requests?",
     "We use stale-while-revalidate with soft and hard TTLs plus single-flight distributed locking or jittered expiration so one worker refreshes PostgreSQL in the background while peers serve slightly stale cached data immediately."),
    ("What is the difference between a TCP connection timeout and an HTTP read timeout in microservices?",
     "TCP connect timeout bounds the SYN/SYN-ACK handshake when a host is unreachable, whereas read timeout bounds how long the client waits for response bytes after connecting, protecting worker pools from hung upstream inference."),
    ("Explain time and space complexity of finding the kth largest element using a min-heap.",
     "Maintaining a min-heap of size k over n elements takes O(n log k) time because each insertion or replacement costs O(log k), and O(k) auxiliary memory compared to O(n log n) for a full sort."),
    ("How do JWT httpOnly cookies mitigate XSS token theft compared to localStorage?",
     "Storing JWTs in httpOnly, Secure, SameSite cookies prevents client-side JavaScript from reading document.cookie during an XSS payload, while localStorage is directly readable by any injected script."),
    ("Why do WebSocket clusters behind multiple Node.js PM2 workers need Redis Pub/Sub?",
     "Each PM2 worker holds its own in-memory WebSocket connection map. Redis Pub/Sub broadcasts session supersede or cache eviction events across all worker processes so state stays consistent regardless of which worker owns the socket."),
]


def percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    rank = (pct / 100.0) * (len(sorted_vals) - 1)
    low = int(rank)
    high = min(low + 1, len(sorted_vals) - 1)
    weight = rank - low
    return sorted_vals[low] * (1.0 - weight) + sorted_vals[high] * weight


def summarize_latencies(latencies_ms: list[float]) -> dict:
    s = sorted(latencies_ms)
    return {
        "runs": len(s),
        "min_ms": round(s[0], 1) if s else 0,
        "mean_ms": round(statistics.mean(s), 1) if s else 0,
        "p50_ms": round(percentile(s, 50), 1),
        "p95_ms": round(percentile(s, 95), 1),
        "p99_ms": round(percentile(s, 99), 1),
        "max_ms": round(s[-1], 1) if s else 0,
    }


async def benchmark_local_ollama_baseline() -> dict:
    """Run historical local Ollama GGUF baseline (4-core thread spec + native 6-core) and immediately unload."""
    ollama_url = os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
    model = "skillnox-qwen:latest"

    # Ensure ollama server is reachable (start briefly if needed)
    proc = None
    async with httpx.AsyncClient(timeout=180.0) as client:
        try:
            r = await client.get(f"{ollama_url}/api/tags", timeout=3.0)
            r.raise_for_status()
        except Exception:
            proc = subprocess.Popen(
                ["ollama", "serve"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            await asyncio.sleep(3.0)

        results = {}
        prompt = (
            "You are a technical interviewer. Evaluate this candidate answer concisely with Score (0-100), Feedback (2 sentences), and IdealAnswer (2 sentences).\n"
            f"Question: {SCORECARD_CASES[0][0]}\n"
            f"Candidate Answer: {SCORECARD_CASES[0][1]}"
        )

        # Warmup model load once on pure CPU (num_gpu=0 bypasses legacy 2GB GT 710 Vulkan stall)
        print("[Ollama] Warming up skillnox-qwen:latest (8.2B Q4_K_M) in CPU RAM...", flush=True)
        await client.post(
            f"{ollama_url}/api/generate",
            json={"model": model, "prompt": "Say ready.", "stream": False, "options": {"num_gpu": 0, "num_ctx": 2048, "num_predict": 8, "num_thread": 4}},
        )

        for label, num_threads in [("4_core_thread_cap", 4), ("6_core_native_host", 6)]:
            run_rates = []
            run_walls = []
            sample_log = {}
            for i in range(2):
                q_text, a_text = SCORECARD_CASES[i]
                p_i = (
                    "Evaluate this technical interview answer with Score: [0-100], Feedback: [2 sentences], IdealAnswer: [2 sentences].\n"
                    f"Question: {q_text}\nAnswer: {a_text}"
                )
                t0 = time.perf_counter()
                resp = await client.post(
                    f"{ollama_url}/api/generate",
                    json={
                        "model": model,
                        "prompt": p_i,
                        "stream": False,
                        "options": {
                            "num_gpu": 0,
                            "num_ctx": 2048,
                            "num_thread": num_threads,
                            "num_predict": 100,
                            "temperature": 0.2,
                        },
                    },
                )
                wall_ms = (time.perf_counter() - t0) * 1000.0
                data = resp.json()
                eval_count = int(data.get("eval_count") or 0)
                eval_duration_ns = int(data.get("eval_duration") or 1)
                tok_per_s = eval_count / (eval_duration_ns / 1e9)
                run_rates.append(tok_per_s)
                run_walls.append(wall_ms)
                sample_log = {
                    "eval_count_tokens": eval_count,
                    "eval_duration_s": round(eval_duration_ns / 1e9, 3),
                    "prompt_eval_count": data.get("prompt_eval_count"),
                    "prompt_eval_duration_s": round(int(data.get("prompt_eval_duration") or 0) / 1e9, 3),
                    "tokens_per_sec": round(tok_per_s, 2),
                    "wall_time_ms": round(wall_ms, 1),
                }
                print(f"[Ollama {label} Run {i+1}/2] {tok_per_s:.2f} tokens/s ({eval_count} tok in {wall_ms:.0f} ms)", flush=True)

            results[label] = {
                "num_thread": num_threads,
                "mean_tokens_per_sec": round(statistics.mean(run_rates), 2),
                "runs_tokens_per_sec": [round(x, 2) for x in run_rates],
                "mean_wall_ms": round(statistics.mean(run_walls), 1),
                "last_run_raw_metrics": sample_log,
            }

        # Immediately unload model from RAM (`keep_alive: 0`) so production keeps zero Ollama RAM overhead
        await client.post(
            f"{ollama_url}/api/generate",
            json={"model": model, "prompt": "", "keep_alive": 0},
        )
        print("[Ollama Cleanup] Unloaded skillnox-qwen:latest from RAM (keep_alive=0)")

    if proc is not None:
        proc.terminate()

    return results


async def benchmark_cloud_scorecards(num_runs: int = 30) -> dict:
    """Run 30 uncached Cloud LLM scorecard evaluations through the production Groq -> NVIDIA NIM router."""
    os.environ.pop("SKILLNOX_MOCK_LLM", None)
    engine = OllamaLLM()

    latencies_ms: list[float] = []
    scores: list[int] = []
    errors = 0

    print(f"\n[Cloud Benchmark] Running {num_runs} live uncached scorecard evaluations (Groq primary -> NVIDIA NIM failover)...")
    for idx in range(num_runs):
        base_q, base_a = SCORECARD_CASES[idx % len(SCORECARD_CASES)]
        # Append unique run nonce so L1/Redis eval cache never short-circuits the live network timing
        unique_q = f"[BenchRun-{idx+1}-{int(time.time()*1000)}] {base_q}"
        t0 = time.perf_counter()
        try:
            res = await engine.evaluate_answer_async(unique_q, base_a)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            latencies_ms.append(elapsed_ms)
            scores.append(int(res.get("score", 0)))
            print(f"  Run {idx+1:02d}/{num_runs}: {elapsed_ms:7.1f} ms | score={res.get('score')}")
        except Exception as exc:
            errors += 1
            print(f"  Run {idx+1:02d}/{num_runs}: ERROR ({exc})")
        await asyncio.sleep(0.35)

    # Also measure direct NVIDIA NIM 10-run sample so both providers have explicit p50/p95 telemetry
    nvidia_latencies_ms: list[float] = []
    nvidia_keys = engine._get_nvidia_keys()
    nvidia_model = os.environ.get("NVIDIA_MODEL", "nvidia/nemotron-3.5-bolt-e4b")
    if nvidia_keys:
        print(f"\n[NVIDIA NIM Direct] Running 10 direct scorecard calls against {nvidia_model}...")
        for idx in range(10):
            q_text, a_text = SCORECARD_CASES[idx % len(SCORECARD_CASES)]
            key = nvidia_keys[idx % len(nvidia_keys)]
            t0 = time.perf_counter()
            try:
                resp = await engine._async_client.post(
                    "https://integrate.api.nvidia.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={
                        "model": nvidia_model,
                        "messages": [
                            {"role": "system", "content": "Evaluate answer concisely: Score: [0-100]\nFeedback: [2 sentences]\nIdealAnswer: [2 sentences]"},
                            {"role": "user", "content": f"Question: {q_text}\nAnswer: {a_text}"},
                        ],
                        "temperature": 0.3,
                        "max_tokens": 350,
                    },
                    timeout=25.0,
                )
                resp.raise_for_status()
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                nvidia_latencies_ms.append(elapsed_ms)
                print(f"  NVIDIA Run {idx+1:02d}/10: {elapsed_ms:7.1f} ms")
            except Exception as exc:
                print(f"  NVIDIA Run {idx+1:02d}/10: ERROR ({exc})")
            await asyncio.sleep(0.35)

    await engine.close()
    return {
        "primary_cloud_pool_30_runs": {
            "primary_model": os.environ.get("GROQ_LLM_MODEL", "openai/gpt-oss-20b"),
            "failover_model": nvidia_model,
            **summarize_latencies(latencies_ms),
            "raw_latencies_ms": [round(x, 1) for x in latencies_ms],
            "errors": errors,
            "mean_score_awarded": round(statistics.mean(scores), 1) if scores else 0,
        },
        "nvidia_nim_direct_10_runs": {
            "model": nvidia_model,
            **summarize_latencies(nvidia_latencies_ms),
            "raw_latencies_ms": [round(x, 1) for x in nvidia_latencies_ms],
        },
    }


async def main():
    cpu_info = {
        "processor": platform.processor(),
        "machine": platform.machine(),
        "os": f"{platform.system()} {platform.release()} ({platform.version()})",
        "logical_cpus": os.cpu_count(),
        "cpu_model": "Intel(R) Core(TM) i7-8700 CPU @ 3.20GHz (6 Physical Cores / 12 Logical Threads, 31.8 GB RAM)",
    }
    print("=== Skillnox AI LLM Migration Benchmark ===")
    print(json.dumps(cpu_info, indent=2))

    ollama_res = await benchmark_local_ollama_baseline()
    cloud_res = await benchmark_cloud_scorecards(30)

    report = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "host_spec": cpu_info,
        "local_ollama_pre_migration_baseline": ollama_res,
        "cloud_llm_production_timings": cloud_res,
    }
    out_path = Path(__file__).resolve().parent / "llm_migration_results.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nSaved full benchmark results to {out_path}")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
