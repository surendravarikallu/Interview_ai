import os
import pytest
from fastapi.testclient import TestClient
import services.api_service as api_mod


@pytest.fixture
def client(monkeypatch, api_key):
    monkeypatch.setenv("SKILLNOX_MOCK_LLM", "1")
    monkeypatch.setenv("SKILLNOX_MOCK_MIN_MS", "2")
    monkeypatch.setenv("SKILLNOX_MOCK_MAX_MS", "8")
    monkeypatch.setattr(api_mod, "AI_SERVICE_API_KEY", api_key)
    with TestClient(api_mod.app) as c:
        yield c


def test_health_endpoint_is_public_and_reports_cloud_pools(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "healthy"
    assert body["service"] == "Skillnox Python AI Service"
    assert "telemetry" in body
    assert "groq_pool_size" in body
    assert "nvidia_pool_size" in body


def test_protected_endpoints_reject_missing_or_invalid_api_key(client):
    unauth = client.post("/api/answer/evaluate", json={"question": "What is REST?", "answer": "Stateless HTTP API."})
    assert unauth.status_code == 401

    wrong = client.post(
        "/api/answer/evaluate",
        headers={"X-API-Key": "wrong-secret"},
        json={"question": "What is REST?", "answer": "Stateless HTTP API."},
    )
    assert wrong.status_code == 401


def test_answer_evaluation_and_communication_endpoints(client, api_key):
    headers = {"X-API-Key": api_key}
    r1 = client.post(
        "/api/answer/evaluate",
        headers=headers,
        json={
            "question": "Explain PostgreSQL MVCC concurrency control.",
            "answer": "MVCC gives each transaction a snapshot using tuple xmin/xmax versions so readers never block writers.",
        },
    )
    assert r1.status_code == 200
    data1 = r1.json()["data"]
    assert 0 <= data1["score"] <= 100
    assert len(data1["feedback"]) > 10

    r2 = client.post(
        "/api/answer/evaluate-communication",
        headers=headers,
        json={
            "question": "Walk through a production bug you fixed.",
            "answer": "I isolated a connection leak using pool telemetry, added bounded timeouts, and verified p95 recovery.",
        },
    )
    assert r2.status_code == 200
    data2 = r2.json()["data"]
    assert 0 <= data2["overall"] <= 100
    assert "clarity" in data2


def test_question_feedback_personality_and_career_ops_openai_bridge(client, api_key):
    headers = {"X-API-Key": api_key}

    rq = client.post(
        "/api/llm/generate-question",
        headers=headers,
        json={"question_type": "technical", "context": "Distributed Caching & Redis", "difficulty": "medium"},
    )
    assert rq.status_code == 200
    assert len(rq.json()["question"]) > 15

    rf = client.post(
        "/api/llm/generate-feedback",
        headers=headers,
        json={
            "student_name": "Priya Sharma",
            "interview_types": ["technical", "hr"],
            "difficulty": "medium",
            "overall_score": 81.0,
            "technical_score": 83.0,
            "communication_score": 79.0,
            "emotion_score": 75.0,
            "voice_score": 80.0,
            "questions_and_answers": [{"question": "Explain Redis TTL.", "answer": "Expires keys automatically.", "score": "83%"}],
        },
    )
    assert rf.status_code == 200
    assert "feedback" in rf.json()
    assert isinstance(rf.json()["improvements"], list)

    rp = client.post(
        "/api/personality/analyze",
        headers=headers,
        json={"responses": ["I break complex problems into measurable milestones.", "I collaborate openly across teams."]},
    )
    assert rp.status_code == 200
    assert "dominant_traits" in rp.json()["data"]

    # Career-Ops OpenAI-compatible bridge supports Bearer token authentication
    rc = client.post(
        "/v1/chat/completions",
        headers={"Authorization": f"Bearer {api_key}"},
        json={
            "model": "openai/gpt-oss-20b",
            "messages": [{"role": "user", "content": "Summarize ATS fit in JSON."}],
            "response_format": {"type": "json_object"},
        },
    )
    assert rc.status_code == 200
    c_body = rc.json()
    assert c_body["object"] == "chat.completion"
    assert len(c_body["choices"][0]["message"]["content"]) > 2
