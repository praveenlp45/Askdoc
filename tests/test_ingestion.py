import pytest
from backend.ingestion.chunker import TextChunker
from backend.ingestion.loaders import DocumentLoaders
from backend.schemas.documents import DocumentType


def test_text_cleaner():
    chunker = TextChunker()
    dirty_text = "Hello   world!\r\n\r\n\n\nThis is a    test."
    cleaned = chunker.clean_text(dirty_text)
    assert "\r" not in cleaned
    assert "   " not in cleaned
    assert "Hello world!" in cleaned
    assert "This is a test." in cleaned


def test_chunking_paragraphs():
    chunker = TextChunker(chunk_size=100, chunk_overlap=20)
    text = (
        "Paragraph 1 contains some introductory details about the RAG system.\n\n"
        "Paragraph 2 discusses dense embeddings using vector representations.\n\n"
        "Paragraph 3 covers BM25 sparse lexical indices and inverted ranking."
    )
    chunks = chunker.chunk_text(
        text=text,
        doc_id="test-doc-1",
        doc_name="test.txt",
        doc_type=DocumentType.TXT,
    )

    assert len(chunks) >= 2
    for chunk in chunks:
        assert chunk.doc_id == "test-doc-1"
        assert chunk.doc_name == "test.txt"
        assert len(chunk.text) > 0
        assert chunk.token_count > 0


def test_loader_text():
    loaders = DocumentLoaders()
    sample_md = "# Architecture\n\nSynthetix RAG uses LangGraph and Qdrant."
    chunks = loaders.load_text(sample_md, "arch.md", "doc-123", DocumentType.MARKDOWN)
    assert len(chunks) == 1
    assert "Synthetix RAG" in chunks[0].text
    assert chunks[0].doc_type == DocumentType.MARKDOWN
