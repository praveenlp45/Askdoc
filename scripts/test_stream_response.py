import requests
import json
import time

base_url = 'https://askdoc-production-899281a3.up.railway.app'
payload = {
    "query": "Summarize the key takeaways and main conclusions of _Praveen_Yadav_0046_DBMS_Project_Report",
    "mode": "rag",
    "conversation_id": f"conv-{int(time.time())}",
    "top_k": 5,
    "alpha": 0.5,
}

print(f"Connecting to {base_url}/api/chat/stream ...")
with requests.post(f"{base_url}/api/chat/stream", json=payload, stream=True, timeout=60) as resp:
    print(f"Status: {resp.status_code}")
    print(f"Headers: {resp.headers}")
    for raw_chunk in resp.iter_lines():
        if raw_chunk:
            decoded = raw_chunk.decode('utf-8', errors='ignore')
            print("LINE:", repr(decoded))
