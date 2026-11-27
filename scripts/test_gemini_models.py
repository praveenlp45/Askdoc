from google import genai
from backend.utils.config import settings

key = settings.GEMINI_API_KEY.strip("\"' ")
client = genai.Client(api_key=key)

for m in ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"]:
    try:
        r = client.models.generate_content(model=m, contents="Say hello in one word")
        print(f"Model {m}: SUCCESS -> {r.text.strip()}")
    except Exception as e:
        print(f"Model {m}: FAILED -> {e}")
