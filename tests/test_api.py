from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert "documents_indexed" in data
    assert "vector_store" in data


def test_list_documents():
    response = client.get("/api/documents")
    assert response.status_code == 200
    data = response.json()
    assert "total" in data
    assert "documents" in data
    assert data["total"] >= 1  # Contains seed architecture document


def test_chat_query():
    response = client.post(
        "/api/chat",
        json={"query": "What is Synthetix Intelligence RAG?", "stream": False},
    )
    assert response.status_code == 200
    data = response.json()
    assert "answer" in data
    assert "citations" in data
    assert "agent_steps" in data
    assert len(data["agent_steps"]) > 0
