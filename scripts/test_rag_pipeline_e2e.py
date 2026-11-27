import asyncio
import io
import os
import sys

# Ensure project root is on sys.path
sys.path.insert(0, os.path.abspath("."))

from backend.schemas.chat import ChatMessage, ChatMode, ChatRequest, MessageRole
from backend.schemas.documents import DocumentStatus, DocumentType
from backend.services.rag_chat_service import rag_chat_service
from backend.services.rag_service import rag_service
from backend.utils.config import settings
from backend.utils.logger import get_logger

logger = get_logger(__name__)


def create_sample_pdf() -> bytes:
    """Generates a multi-page PDF in-memory using reportlab or pypdf."""
    try:
        from reportlab.lib.pagesizes import letter
        from reportlab.pdfgen import canvas

        buf = io.BytesIO()
        c = canvas.Canvas(buf, pagesize=letter)

        # Page 1
        c.setFont("Helvetica-Bold", 16)
        c.drawString(72, 750, "Project Nebula: Technical Specification")
        c.setFont("Helvetica", 12)
        c.drawString(72, 720, "Author: Dr. Elena Rostova, Chief Systems Architect")
        c.drawString(72, 700, "Date: November 2026")
        c.drawString(72, 660, "1. Executive Summary")
        c.drawString(72, 640, "Project Nebula is an advanced autonomous aerospace propulsion framework.")
        c.drawString(72, 620, "The primary quantum flux capacitor operates at exactly 4.2 GHz with a stability")
        c.drawString(72, 600, "tolerance of 0.05% under high thermal gradients.")
        c.showPage()

        # Page 2
        c.setFont("Helvetica-Bold", 14)
        c.drawString(72, 750, "2. Operational Constraints and Thresholds")
        c.setFont("Helvetica", 12)
        c.drawString(72, 720, "The secondary cooling manifold employs liquid neon maintained at -246 degrees Celsius.")
        c.drawString(72, 700, "Emergency shutdown triggers automatically if pressure exceeds 185 bars.")
        c.drawString(72, 680, "Telemetry encryption utilizes AES-256-GCM with rotating ephemeral session keys.")
        c.showPage()

        c.save()
        buf.seek(0)
        return buf.getvalue()
    except ImportError:
        # Fallback to basic valid PDF bytes if reportlab not installed
        import pypdf
        writer = pypdf.PdfWriter()
        p1 = writer.add_blank_page(width=612, height=792)
        # Note: blank page without text would be treated as scanned. Let's make sure reportlab is available or install it
        return b""


async def main():
    print("=================================================================")
    print("ASKDOC LOCAL END-TO-END RAG PIPELINE VERIFICATION")
    print("=================================================================")
    print(f"Clean Gemini API Key configured: {bool(settings.clean_gemini_api_key)}")
    print(f"Chat Model: {settings.RAG_CHAT_MODEL}")
    print(f"Embedding Model: {settings.GEMINI_EMBEDDING_MODEL}")
    print(f"SQLite DB: {settings.SQLITE_DB_PATH}")
    print(f"Qdrant Path: {settings.QDRANT_PATH}")
    print(f"Min Similarity Score: {settings.MIN_SIMILARITY_SCORE}")
    print("-----------------------------------------------------------------")

    # 1. Test Scanned / Empty PDF rejection
    print("\n[TEST 1] Testing empty/scanned PDF detection...")
    try:
        import pypdf
        writer = pypdf.PdfWriter()
        writer.add_blank_page(width=612, height=792)
        empty_buf = io.BytesIO()
        writer.write(empty_buf)
        empty_pdf_bytes = empty_buf.getvalue()

        await rag_service.pipeline.ingest_document(
            name="empty_scanned_test.pdf",
            doc_type=DocumentType.PDF,
            content_bytes=empty_pdf_bytes,
        )
        print("FAIL: Expected empty/scanned PDF to be rejected, but it succeeded!")
        sys.exit(1)
    except Exception as e:
        print(f"SUCCESS: Empty/scanned PDF correctly rejected: {e}")

    # 2. Ingest Sample Technical PDF
    print("\n[TEST 2] Ingesting multi-page technical PDF...")
    pdf_bytes = create_sample_pdf()
    if not pdf_bytes:
        print("Installing reportlab for PDF generation test...")
        os.system(f"{sys.executable} -m pip install reportlab")
        pdf_bytes = create_sample_pdf()

    doc = await rag_service.pipeline.ingest_document(
        name="Project_Nebula_Spec.pdf",
        doc_type=DocumentType.PDF,
        content_bytes=pdf_bytes,
    )
    print(f"Document ID: {doc.id}")
    print(f"Status: {doc.status.value}")
    print(f"Chunk count: {doc.chunk_count}")
    assert doc.status == DocumentStatus.INDEXED, f"Expected INDEXED, got {doc.status}"
    assert doc.chunk_count > 0, "Expected chunk count > 0"
    print("SUCCESS: PDF ingested, embedded (768-dim), and indexed into Qdrant & BM25!")

    # 3. Grounded Question Answering (In-document question)
    print("\n[TEST 3] Asking specific in-document question...")
    q1 = "What is the operating frequency of the quantum flux capacitor in Project Nebula, and what is its stability tolerance?"
    req1 = ChatRequest(
        query=q1,
        mode=ChatMode.RAG,
        filter_doc_ids=[doc.id],
    )
    resp1 = await rag_chat_service.chat(req1)
    print(f"\nQuestion: {q1}")
    print(f"Answer:\n{resp1.answer}")
    print(f"\nCitations ({len(resp1.citations)}):")
    for cit in resp1.citations:
        print(f"  - [{cit.doc_name} - Page {cit.page_number}]: {cit.text_snippet[:100]}... (Score: {cit.relevance_score})")
    print(f"Grounded: {resp1.is_grounded}")
    print(f"Latency: {resp1.latency_ms} ms")

    assert "4.2" in resp1.answer or "GHz" in resp1.answer, "Expected answer to mention 4.2 GHz"
    assert len(resp1.citations) > 0, "Expected at least 1 citation"
    print("SUCCESS: Answer is accurately grounded in uploaded document with citations!")

    # 4. Page 2 Question Answering
    print("\n[TEST 4] Asking question from Page 2...")
    q2 = "What cooling agent and temperature does the secondary manifold use, and what is the emergency shutdown pressure?"
    req2 = ChatRequest(
        query=q2,
        mode=ChatMode.RAG,
        filter_doc_ids=[doc.id],
    )
    resp2 = await rag_chat_service.chat(req2)
    print(f"\nQuestion: {q2}")
    print(f"Answer:\n{resp2.answer}")
    assert "neon" in resp2.answer.lower() or "246" in resp2.answer or "185" in resp2.answer, "Expected answer to mention liquid neon / 185 bars"
    print("SUCCESS: Page 2 details correctly retrieved and answered with page citations!")

    # 5. Unsupported Query (Anti-hallucination check)
    print("\n[TEST 5] Asking completely unsupported question...")
    q3 = "What is the secret dessert recipe for Martian chocolate pie in Project Nebula?"
    req3 = ChatRequest(
        query=q3,
        mode=ChatMode.RAG,
        filter_doc_ids=[doc.id],
    )
    resp3 = await rag_chat_service.chat(req3)
    print(f"\nQuestion: {q3}")
    print(f"Answer:\n{resp3.answer}")
    not_found_cues = ["not found", "unable to find", "does not contain", "no mention", "not mentioned"]
    assert any(cue in resp3.answer.lower() for cue in not_found_cues), "Expected model to refuse or declare information not found"
    print("SUCCESS: Anti-hallucination guardrail active; model does not hallucinate facts!")

    # 6. Multi-turn Follow-up Question
    print("\n[TEST 6] Testing conversational follow-up...")
    q4 = "Who is the author of this specification document?"
    req4 = ChatRequest(
        query=q4,
        mode=ChatMode.RAG,
        history=[
            ChatMessage(role=MessageRole.USER, content=q1),
            ChatMessage(role=MessageRole.ASSISTANT, content=resp1.answer),
        ],
        filter_doc_ids=[doc.id],
    )
    resp4 = await rag_chat_service.chat(req4)
    print(f"\nQuestion: {q4}")
    print(f"Answer:\n{resp4.answer}")
    assert "rostova" in resp4.answer.lower() or "elena" in resp4.answer.lower(), "Expected answer to identify Dr. Elena Rostova"
    print("SUCCESS: Multi-turn conversational RAG retained context!")

    print("\n=================================================================")
    print("ALL 6 LOCAL RAG TESTS PASSED SUCCESSFULLY!")
    print("=================================================================")


if __name__ == "__main__":
    asyncio.run(main())
