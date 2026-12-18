import asyncio
import pytest
from fastapi.testclient import TestClient
import services.api_service as api_mod
from utils import redis_cache


@pytest.fixture
def client(monkeypatch, api_key):
    monkeypatch.setenv("SKILLNOX_MOCK_LLM", "1")
    monkeypatch.setenv("SKILLNOX_MOCK_MIN_MS", "2")
    monkeypatch.setenv("SKILLNOX_MOCK_MAX_MS", "6")
    monkeypatch.setattr(api_mod, "AI_SERVICE_API_KEY", api_key)
    with TestClient(api_mod.app) as c:
        yield c


def test_agentic_interview_turn_enforces_3_turn_topic_cap_and_skip_advance(client, api_key):
    headers = {"X-API-Key": api_key}
    # Turn 3 on same topic must force ADVANCE to a new uncovered topic
    resp = client.post(
        "/api/agent/interview-turn",
        headers=headers,
        json={
            "interview_id": "test-int-001",
            "candidate_answer": "I don't know this topic, please move on to the next topic.",
            "current_topic": "Database Indexing",
            "topic_turn_count": 3,
            "consecutive_struggles": 2,
            "topics_covered": ["Database Indexing"],
            "planned_topics": [{"round": "technical", "topic": "Redis Caching", "question": "Explain Redis eviction policies."}],
            "conversation_history": [{"interviewer": "What is a B-tree?", "candidate": "Not sure"}],
            "time_elapsed_seconds": 180,
            "total_duration_seconds": 900,
        },
    )
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["decision"] in ("ADVANCE", "CONCLUSION")
    assert data["next_topic"].lower() != "database indexing"


def test_resume_parse_score_jd_extract_and_placement_endpoints(client, api_key):
    headers = {"X-API-Key": api_key}

    r_score = client.post(
        "/api/resume/score",
        headers=headers,
        json={"resume_text": "B.Tech CSE engineer skilled in Python, FastAPI, PostgreSQL, Docker, Redis, and AWS. Built 3 production apps."},
    )
    assert r_score.status_code == 200
    assert r_score.json()["success"] is True

    r_jd = client.post(
        "/api/jd/extract",
        headers=headers,
        json={"jd_text": "Looking for Software Engineer proficient in Python, React, TypeScript, PostgreSQL, and Docker."},
    )
    assert r_jd.status_code == 200
    assert r_jd.json()["success"] is True

    r_place = client.post(
        "/api/placement/predict",
        headers=headers,
        json={
            "resume_score": 82.0,
            "jd_score": 84.0,
            "technical_score": 80.0,
            "hr_score": 78.0,
            "gd_score": 76.0,
            "emotion_score": 75.0,
            "voice_score": 77.0,
        },
    )
    assert r_place.status_code == 200
    p_data = r_place.json()["data"]
    assert "probability_30_days" in p_data
    assert "probability_90_days" in p_data

    r_gap = client.post(
        "/api/skill-gap/analyze",
        headers=headers,
        json={
            "resume_text": "Python, FastAPI, SQL, Git",
            "jd_text": "Required: Python, FastAPI, PostgreSQL, Docker, Kubernetes, Redis",
        },
    )
    assert r_gap.status_code == 200
    assert r_gap.json()["success"] is True

    r_follow = client.post(
        "/api/llm/generate-followup",
        headers=headers,
        json={
            "previous_question": "How does Redis handle key expiration?",
            "answer": "It uses passive expiration on access plus periodic active sampling.",
            "interview_type": "technical",
        },
    )
    assert r_follow.status_code == 200
    assert "question" in r_follow.json()

    r_gd = client.post("/api/llm/generate-gd-topic", headers=headers)
    assert r_gd.status_code == 200
    assert "topic" in r_gd.json()


def test_code_review_and_streaming_chat_completions(client, api_key):
    headers = {"X-API-Key": api_key}

    r_code = client.post(
        "/api/code/review",
        headers=headers,
        json={
            "problem_statement": "Return all active users ordered by created_at descending.",
            "code": "SELECT id, email FROM users WHERE is_active = true ORDER BY created_at DESC;",
            "language": "sql",
        },
    )
    assert r_code.status_code == 200

    r_stream = client.post(
        "/v1/chat/completions",
        headers={"Authorization": f"Bearer {api_key}"},
        json={
            "model": "openai/gpt-oss-20b",
            "stream": True,
            "messages": [{"role": "user", "content": "Give a concise greeting."}],
        },
    )
    assert r_stream.status_code == 200
    assert "data: [DONE]" in r_stream.text


def test_redis_cache_graceful_roundtrip():
    async def _run():
        key = "pytest:unit:roundtrip"
        await redis_cache.set_json(key, {"ok": True, "v": 42}, ttl_seconds=15)
        got = await redis_cache.get_json(key)
        if got is not None:
            assert got["v"] == 42
        ready = await redis_cache.filter_ready_keys_redis("groq", ["k_unit_1", "k_unit_2"])
        assert ready is None or "k_unit_1" in ready

    asyncio.run(_run())
