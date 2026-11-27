import asyncio
import json
import time
from typing import Any, AsyncGenerator, Dict, List, Optional
from google import genai
from google.genai import types
from backend.schemas.chat import AgentStep, ChatMessage, ChatResponse, MessageRole
from backend.utils.config import settings
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class GeneralChatService:
    """
    Dedicated service for General AI Chat Mode.
    Provides conversational AI for coding, debugging, writing, math, and daily dialogue.
    Completely decoupled from document indexing and Qdrant vector storage.
    """

    SYSTEM_INSTRUCTION = (
        "You are Synthetix Intelligence Assistant, an articulate, friendly, and expert AI partner. "
        "You assist with all everyday, academic, and professional tasks including:\n"
        "- Software engineering, architecture, and code debugging\n"
        "- Mathematics, logic, and scientific problem-solving\n"
        "- Content writing, essays, emails, and translations\n"
        "- Brainstorming, planning, and concept explanation\n"
        "- General conversation and daily discussion\n\n"
        "Provide thorough, structured answers using GitHub-flavored markdown, clear headings, "
        "concise bullet points, and syntax-highlighted code blocks where appropriate. "
        "Maintain conversational context across follow-up queries."
    )

    def __init__(self):
        self._client: Optional[genai.Client] = None

    @property
    def client(self) -> Optional[genai.Client]:
        if not self._client and settings.GEMINI_API_KEY:
            self._client = genai.Client(
                api_key=settings.GEMINI_API_KEY,
                http_options={"headers": {"User-Agent": "synthetix-general-chat"}},
            )
        return self._client

    def _format_history_contents(
        self, query: str, history: List[ChatMessage]
    ) -> List[types.Content]:
        """Formats conversation history into Gemini Content objects."""
        contents: List[types.Content] = []
        # Keep last 10 messages for context
        recent_history = history[-10:] if history else []
        for msg in recent_history:
            role = "user" if msg.role == MessageRole.USER else "model"
            contents.append(
                types.Content(
                    role=role,
                    parts=[types.Part.from_text(text=msg.content)],
                )
            )

        contents.append(
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=query)],
            )
        )
        return contents

    async def _call_gemini_fallback(
        self, contents: List[types.Content], preferred_model: str
    ) -> Optional[str]:
        """Attempts generation with fallback across stable Gemini models."""
        client = self.client
        if not client:
            return None

        candidate_models = [
            preferred_model,
            "gemini-3.5-flash",
            "gemini-flash-latest",
            "gemini-3.8-flash",
        ]

        seen = set()
        for model_name in candidate_models:
            if model_name in seen:
                continue
            seen.add(model_name)
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=self.SYSTEM_INSTRUCTION,
                        temperature=0.7,
                    ),
                )
                if response and response.text:
                    return response.text
            except Exception as e:
                logger.warning("gemini_general_model_failed", model=model_name, error=str(e))
                continue

        return None

    async def _call_nvidia_fallback(self, query: str, history: List[ChatMessage]) -> Optional[str]:
        """Fallback to NVIDIA NIM if configured."""
        if not settings.NVIDIA_API_KEY:
            return None

        try:
            import urllib.request

            messages = [{"role": "system", "content": self.SYSTEM_INSTRUCTION}]
            for msg in history[-8:]:
                messages.append(
                    {
                        "role": "user" if msg.role == MessageRole.USER else "assistant",
                        "content": msg.content,
                    }
                )
            messages.append({"role": "user", "content": query})

            req = urllib.request.Request(
                "https://integrate.api.nvidia.com/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {settings.NVIDIA_API_KEY}",
                    "Content-Type": "application/json",
                },
                data=json.dumps(
                    {
                        "model": settings.NVIDIA_MODEL,
                        "messages": messages,
                        "max_tokens": 1500,
                        "temperature": 0.7,
                    }
                ).encode("utf-8"),
            )
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                choice = data.get("choices", [{}])[0].get("message", {})
                content = choice.get("content") or choice.get("reasoning_content")
                if content:
                    return content.strip()
        except Exception as e:
            logger.warning("nvidia_general_fallback_failed", error=str(e))
        return None

    async def chat(
        self,
        query: str,
        history: Optional[List[ChatMessage]] = None,
        model: Optional[str] = None,
    ) -> ChatResponse:
        """Executes general AI chat and returns response."""
        start_time = time.perf_counter()
        target_model = model or settings.GENERAL_CHAT_MODEL
        history = history or []
        contents = self._format_history_contents(query, history)

        answer = await self._call_gemini_fallback(contents, target_model)

        if not answer:
            # Try NVIDIA fallback
            answer = await self._call_nvidia_fallback(query, history)

        if not answer:
            answer = (
                "Hello! I am Synthetix AI Assistant. I am ready to help you with programming, "
                "writing, calculations, brainstorms, or general questions. Please ensure your "
                "API keys are configured properly in `.env`."
            )

        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

        agent_step = AgentStep(
            node="answer_generator",
            status="completed",
            summary="Generated contextual response via General AI Chat",
            duration_ms=latency_ms,
            details={"mode": "general", "model": target_model},
        )

        return ChatResponse(
            answer=answer,
            citations=[],  # No citations in General Mode
            agent_steps=[agent_step],
            is_grounded=True,
            retries_used=0,
            suggested_followups=[
                "Can you provide a code example for this?",
                "Could you explain this in simpler terms?",
                "What are the best practices to consider here?",
            ],
            latency_ms=latency_ms,
        )

    async def chat_stream(
        self,
        query: str,
        history: Optional[List[ChatMessage]] = None,
        model: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """Streams General Chat response via SSE."""
        chat_resp = await self.chat(query, history, model)

        for step in chat_resp.agent_steps:
            yield f"event: node_step\ndata: {step.model_dump_json()}\n\n"
            await asyncio.sleep(0.02)

        # General chat has no document citations
        yield f"event: citations\ndata: []\n\n"

        words = chat_resp.answer.split(" ")
        for i in range(0, len(words), 3):
            chunk = " ".join(words[i : i + 3]) + " "
            yield f"event: token\ndata: {json.dumps({'text': chunk})}\n\n"
            await asyncio.sleep(0.015)

        yield f"event: done\ndata: {json.dumps({'latency_ms': chat_resp.latency_ms, 'retries': 0})}\n\n"


general_chat_service = GeneralChatService()
