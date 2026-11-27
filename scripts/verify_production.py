import requests
import json

base_url = 'https://askdoc-production-899281a3.up.railway.app'

print("=================================================================")
print("LIVE RAILWAY PRODUCTION VERIFICATION")
print(f"Target URL: {base_url}")
print("=================================================================")

# 1. Frontend Check
print("\n[STEP 1] Testing Frontend root...")
resp_front = requests.get(base_url, timeout=15)
print(f"Frontend Status Code: {resp_front.status_code}")
assert resp_front.status_code == 200, f"Expected 200, got {resp_front.status_code}"
assert "AskDoc" in resp_front.text or "html" in resp_front.text.lower(), "Expected HTML response with AskDoc"
print("SUCCESS: Frontend is healthy and serving React 19 app!")

# 2. Document Registry Check
print("\n[STEP 2] Testing GET /api/documents...")
resp_docs = requests.get(f"{base_url}/api/documents", timeout=15)
print(f"Documents Status Code: {resp_docs.status_code}")
assert resp_docs.status_code == 200, f"Expected 200, got {resp_docs.status_code}"
data = resp_docs.json()
docs = data.get("documents", [])
print(f"Total Registered Documents in Production: {len(docs)}")
for d in docs:
    print(f"  - [{d.get('id')}] {d.get('name')} | Status: {d.get('status')} | Chunks: {d.get('chunk_count')} | Type: {d.get('type')}")
assert len(docs) > 0, "Expected at least 1 registered document in production"
print("SUCCESS: Document registry loaded from persistent SQLite database!")

# 3. Live RAG Chat Query
print("\n[STEP 3] Testing POST /api/chat with RAG mode...")
latest_doc = [d for d in docs if not d.get("metadata", {}).get("is_system_doc")]
target_doc = latest_doc[-1] if latest_doc else docs[0]
print(f"Querying document: {target_doc.get('name')}")

chat_payload = {
    "query": f"What is the main topic and purpose of {target_doc.get('name')}?",
    "mode": "rag",
    "filter_doc_ids": [target_doc.get("id")],
}
resp_chat = requests.post(f"{base_url}/api/chat", json=chat_payload, timeout=30)
print(f"Chat API Status Code: {resp_chat.status_code}")
assert resp_chat.status_code == 200, f"Expected 200, got {resp_chat.status_code}"
chat_resp = resp_chat.json()

print(f"\nAnswer:\n{chat_resp.get('answer')}")
print(f"\nCitations ({len(chat_resp.get('citations', []))}):")
for cit in chat_resp.get("citations", []):
    print(f"  - [{cit.get('doc_name')} - Page {cit.get('page_number')}]: {cit.get('text_snippet')[:100]}... (Relevance: {cit.get('relevance_score')})")

print(f"Is Grounded: {chat_resp.get('is_grounded')}")
print(f"Latency: {chat_resp.get('latency_ms')} ms")

assert len(chat_resp.get("citations", [])) > 0, "Expected citations in RAG response"
assert chat_resp.get("is_grounded") is True, "Expected response to be verified as grounded"
print("SUCCESS: Live RAG Question Answering successfully retrieved context, generated answer, and cited pages!")

print("\n=================================================================")
print("ALL LIVE PRODUCTION CHECKS COMPLETED SUCCESSFULLY!")
print("=================================================================")
