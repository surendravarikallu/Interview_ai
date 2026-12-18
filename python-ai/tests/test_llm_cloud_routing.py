import asyncio
import json
from unittest.mock import AsyncMock, MagicMock, patch
import httpx
import pytest
from models.llm_models import OllamaLLM, _key_cooldown_until, eval_cache


def _make_httpx_response(status_code: int, payload: dict, headers: dict | None = None) -> httpx.Response:
    req = httpx.Request("POST", "https://api.example.com/v1/chat/completions")
    return httpx.Response(status_code=status_code, json=payload, headers=headers or {}, request=req)


def test_groq_429_fails_over_cleanly_to_nvidia_nim(monkeypatch):
    _key_cooldown_until.clear()
    eval_cache.clear()
    monkeypatch.delenv("SKILLNOX_MOCK_LLM", raising=False)
    monkeypatch.setenv("GROQ_API_KEYS", "gsk_unit_key_1")
    monkeypatch.setenv("NVIDIA_API_KEYS", "nvapi_unit_key_1")

    engine = OllamaLLM(model_name="openai/gpt-oss-20b")

    async def fake_post(url, headers=None, json=None, timeout=None):
        if "groq.com" in url:
            return _make_httpx_response(429, {"error": "rate_limit"}, headers={"Retry-After": "15"})
        return _make_httpx_response(
            200,
            {
                "id": "nv-1",
                "model": "nvidia/nemotron-3.5-bolt-e4b",
                "choices": [
                    {
                        "message": {
                            "content": "Score: 86\nFeedback: Clear distributed systems answer.\nIdealAnswer: Mention quorum writes."
                        },
                        "finish_reason": "stop",
                    }
                ],
            },
        )

    with patch.object(engine._async_client, "post", side_effect=fake_post), \
         patch("models.llm_models.redis_cache.filter_ready_keys_redis", new=AsyncMock(return_value=None)), \
         patch("models.llm_models.redis_cache.mark_key_cooldown", new=AsyncMock(return_value=None)), \
         patch("models.llm_models.redis_cache.get_json", new=AsyncMock(return_value=None)), \
         patch("models.llm_models.redis_cache.set_json", new=AsyncMock(return_value=None)):
        res = asyncio.run(
            engine.evaluate_answer_async(
                "Explain Raft consensus leader election.",
                "Nodes use randomized election timeouts and majority quorum votes to elect a single leader per term.",
            )
        )

    assert res["score"] == 86
    assert "Clear distributed systems answer" in res["feedback"]
    asyncio.run(engine.close())


def test_fail_closed_when_both_groq_and_nvidia_exhausted(monkeypatch):
    _key_cooldown_until.clear()
    monkeypatch.delenv("SKILLNOX_MOCK_LLM", raising=False)
    monkeypatch.setenv("GROQ_API_KEYS", "gsk_exhausted_1")
    monkeypatch.setenv("NVIDIA_API_KEYS", "nvapi_exhausted_1")

    engine = OllamaLLM(model_name="openai/gpt-oss-20b")

    async def fake_all_429(url, headers=None, json=None, timeout=None):
        return _make_httpx_response(429, {"error": "quota_exceeded"}, headers={"Retry-After": "30"})

    with patch.object(engine._async_client, "post", side_effect=fake_all_429), \
         patch("models.llm_models.redis_cache.filter_ready_keys_redis", new=AsyncMock(return_value=None)), \
         patch("models.llm_models.redis_cache.mark_key_cooldown", new=AsyncMock(return_value=None)):
        with pytest.raises(RuntimeError, match="exhausted|unavailable"):
            asyncio.run(engine.generate_async("Generate a technical SQL question."))

    asyncio.run(engine.close())


def test_chat_completions_bridge_normalizes_array_blocks_and_extracts_json(monkeypatch):
    _key_cooldown_until.clear()
    monkeypatch.delenv("SKILLNOX_MOCK_LLM", raising=False)
    monkeypatch.setenv("GROQ_API_KEYS", "gsk_bridge_1")

    engine = OllamaLLM(model_name="openai/gpt-oss-20b")

    async def fake_groq_ok(url, headers=None, json=None, timeout=None):
        return _make_httpx_response(
            200,
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {"content": '```json\n{"match_score": 4.4, "verdict": "Strong Fit"}\n```'},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 90, "completion_tokens": 24, "total_tokens": 114},
            },
        )

    messages = [
        {"role": "system", "content": [{"type": "text", "text": "Evaluate candidate fit in JSON."}]},
        {"role": "user", "content": "Candidate has 3 internships in FastAPI, React, and PostgreSQL."},
    ]

    with patch.object(engine._async_client, "post", side_effect=fake_groq_ok), \
         patch("models.llm_models.redis_cache.filter_ready_keys_redis", new=AsyncMock(return_value=None)):
        result = asyncio.run(engine.chat_completions_async(messages=messages, json_format=True))

    parsed = json.loads(result["content"])
    assert parsed["match_score"] == 4.4
    assert result["usage"]["total_tokens"] == 114
    asyncio.run(engine.close())
