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


def test_agentic_dynamic_two_way_uses_job_context_and_focus_skills(client, api_key):
    headers = {"X-API-Key": api_key}
    # Force ADVANCE with NO pre-baked remaining_planned_topics -> must pick from job_focus_skills
    resp = client.post(
        "/api/agent/interview-turn",
        headers=headers,
        json={
            "interview_id": "test-int-jd-001",
            "candidate_answer": "I don't know much about that, let's skip to the next topic.",
            "current_topic": "Introduction",
            "interview_type": "company",
            "topic_turn_count": 1,
            "consecutive_struggles": 0,
            "topics_covered": [],
            "remaining_planned_topics": [],
            "resume_context": "Built REST APIs with FastAPI and PostgreSQL.",
            "job_context": "TARGET ROLE: SDE I Intern at Amazon\nBuild distributed systems using Java, C++, Python, and AWS.",
            "job_focus_skills": ["Operating Systems", "AWS", "C++"],
            "max_turns": 15,
            "conversation_history": [{"interviewer": "Introduce yourself.", "candidate": "Hi, I am a CS student."}],
            "time_elapsed_seconds": 60,
            "total_duration_seconds": 1200,
        },
    )
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["decision"] == "ADVANCE"
    assert data["next_topic"] == "Operating Systems"
    assert "operating systems" in data["spoken_question"].lower()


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


def test_llm_failure_never_produces_a_grade(monkeypatch):
    import asyncio
    from models.llm_models import get_llm

    llm = get_llm()

    async def _boom(*_args, **_kwargs):
        raise RuntimeError("cloud pool exhausted")

    monkeypatch.setattr(llm, "generate_async", _boom)
    turn = asyncio.run(
        llm.agentic_turn_async(
            candidate_answer="An index is a B-tree structure that lets the database locate matching rows without scanning the table.",
            current_topic="Database Indexing",
        )
    )
    assert turn["evaluation_pending"] is True
    assert turn["spoken_question"]

    review = asyncio.run(llm.code_review_async("Return daily totals", "SELECT 1 FROM unreviewed_code", "sql"))
    assert review["score"] is None
    assert review["review_unavailable"] is True


def test_reply_without_scores_stays_ungraded(monkeypatch):
    import asyncio
    from models.llm_models import get_llm

    llm = get_llm()

    async def _no_scores(*_args, **_kwargs):
        return "I am unable to rate this response."

    monkeypatch.setattr(llm, "generate_async", _no_scores)
    answer = "An ungraded reply about write-ahead logging that is unique to this test."
    assert asyncio.run(llm.evaluate_answer_async("Explain WAL.", answer))["score"] is None
    assert asyncio.run(llm.evaluate_communication_async(answer, "Explain WAL."))["overall"] is None
