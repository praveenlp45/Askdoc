import asyncio
from fastapi.responses import StreamingResponse

async def gen():
    yield "event: token\ndata: {\"text\": \"hello\"}\n\n"
    yield "event: done\ndata: {\"latency\": 100}\n\n"

async def main():
    resp = StreamingResponse(gen(), media_type="text/event-stream")
    async for chunk in resp.body_iterator:
        print("STREAMING CHUNK:", repr(chunk))

if __name__ == "__main__":
    asyncio.run(main())
