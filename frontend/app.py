import io
import json
import time
import pandas as pd
import requests
import streamlit as st

# Configure Streamlit Page
st.set_page_config(
    page_title="Synthetix Intelligence — Agentic RAG Platform",
    page_icon="⚡",
    layout="wide",
    initial_sidebar_state="expanded",
)

# Custom Enterprise CSS conforming to Synthetix design system
st.markdown(
    """
    <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap');

    html, body, [class*="css"] {
        font-family: 'Inter', sans-serif;
    }

    h1, h2, h3, h4, h5, h6 {
        font-family: 'Plus Jakarta Sans', sans-serif;
        color: #0b1c30;
    }

    .main {
        background: #f8f9ff;
    }

    .stButton>button {
        background: linear-gradient(135deg, #2563eb 0%, #7c3aed 100%);
        color: white;
        border: none;
        border-radius: 8px;
        padding: 8px 16px;
        font-weight: 600;
        transition: all 0.2s ease;
    }

    .stButton>button:hover {
        opacity: 0.92;
        box-shadow: 0 4px 14px rgba(37, 99, 235, 0.3);
    }

    .step-box {
        background: rgba(255, 255, 255, 0.9);
        border: 1px solid rgba(226, 232, 240, 0.8);
        border-radius: 8px;
        padding: 10px 14px;
        margin-bottom: 8px;
        font-size: 13px;
    }

    .citation-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 12px;
        margin-top: 8px;
        border-left: 3px solid #2563eb;
    }
    </style>
    """,
    unsafe_allow_html=True,
)

API_BASE_URL = "http://localhost:8000/api"

# Initialize Session State
if "messages" not in st.session_state:
    st.session_state.messages = []
if "agent_telemetry" not in st.session_state:
    st.session_state.agent_telemetry = []

# Sidebar Navigation
with st.sidebar:
    st.markdown("### ⚡ **Synthetix Intelligence**")
    st.caption("Autonomous Agentic RAG Platform")
    st.divider()

    if st.button("➕ New Chat", use_container_width=True):
        st.session_state.messages = []
        st.session_state.agent_telemetry = []
        st.rerun()

    menu = st.radio(
        "Navigation",
        ["Copilot Chat", "Knowledge Base", "Upload Documents", "Web & GitHub Intake", "Settings"],
        index=0,
    )

    st.divider()

    # Engine Status Widget
    try:
        health_resp = requests.get(f"{API_BASE_URL}/health", timeout=2)
        if health_resp.status_code == 200:
            hdata = health_resp.json()
            st.success(f"Backend: Healthy ({hdata['documents_indexed']} docs)")
        else:
            st.warning("Backend: Warning")
    except Exception:
        st.info("Backend running locally or via unified proxy.")


# Main View Routing
if menu == "Copilot Chat":
    st.markdown("## **Enterprise Agentic Copilot**")
    st.caption("Multi-node LangGraph cyclic execution with Hybrid Dense + Sparse BM25 retrieval.")

    # Render Chat History
    for msg in st.session_state.messages:
        with st.chat_message(msg["role"]):
            st.markdown(msg["content"])
            if "citations" in msg and msg["citations"]:
                with st.expander(f"📚 Verified Sources ({len(msg['citations'])})"):
                    for idx, cit in enumerate(msg["citations"], 1):
                        st.markdown(
                            f"**[{idx}] {cit['doc_name']}** "
                            + (f"· *Page {cit['page_number']}*" if cit.get("page_number") else "")
                            + f" · Match: `{cit.get('relevance_score', 0):.2f}`"
                        )
                        st.caption(cit["text_snippet"])

    # Chat Input
    query = st.chat_input("Ask a question about your indexed knowledge base...")

    if query:
        # Append User Message
        st.session_state.messages.append({"role": "user", "content": query})
        with st.chat_message("user"):
            st.markdown(query)

        # Agent Execution Container
        with st.chat_message("assistant"):
            status_container = st.status("Executing Agentic RAG Workflow...", expanded=True)

            try:
                resp = requests.post(
                    f"{API_BASE_URL}/chat",
                    json={"query": query, "stream": False},
                    timeout=45,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    answer = data.get("answer", "")
                    citations = data.get("citations", [])
                    steps = data.get("agent_steps", [])

                    # Render Node Progression
                    for step in steps:
                        node_name = step.get("node", "").replace("_", " ").title()
                        duration = step.get("duration_ms", 0)
                        summary = step.get("summary", "")
                        status_container.write(f"✓ **{node_name}** ({duration}ms) — {summary}")

                    status_container.update(label="Response Synthesized & Verified", state="complete", expanded=False)
                    st.markdown(answer)

                    if citations:
                        with st.expander(f"📚 Verified Sources ({len(citations)})", expanded=True):
                            for idx, cit in enumerate(citations, 1):
                                st.markdown(
                                    f"**[{idx}] {cit['doc_name']}** "
                                    + (f"· *Page {cit['page_number']}*" if cit.get("page_number") else "")
                                    + f" · Relevance Score: `{cit.get('relevance_score', 0):.2f}`"
                                )
                                st.caption(cit["text_snippet"])

                    st.session_state.messages.append({
                        "role": "assistant",
                        "content": answer,
                        "citations": citations,
                    })

                else:
                    status_container.update(label="API Error", state="error")
                    st.error(f"Error ({resp.status_code}): {resp.text}")

            except Exception as e:
                status_container.update(label="Connection Error", state="error")
                st.error(f"Failed to communicate with FastAPI backend: {e}")

    # Export Chat Action
    if st.session_state.messages:
        st.divider()
        col1, col2 = st.columns([1, 4])
        with col1:
            chat_df = pd.DataFrame(st.session_state.messages)
            csv_buffer = io.StringIO()
            chat_df.to_csv(csv_buffer, index=False)
            st.download_button(
                label="📥 Export Chat to CSV",
                data=csv_buffer.getvalue(),
                file_name="synthetix_conversation_export.csv",
                mime="text/csv",
            )


elif menu == "Knowledge Base":
    st.markdown("## **Knowledge Base & Document Registry**")
    st.caption("Active documents stored in Qdrant Vector Store and BM25 Sparse Index.")

    try:
        resp = requests.get(f"{API_BASE_URL}/documents", timeout=5)
        if resp.status_code == 200:
            doc_data = resp.json().get("documents", [])
            if doc_data:
                for doc in doc_data:
                    col1, col2, col3, col4 = st.columns([4, 2, 2, 1])
                    with col1:
                        st.markdown(f"**{doc['name']}**")
                        st.caption(f"ID: `{doc['id']}` · Type: `{doc['type']}`")
                    with col2:
                        st.markdown(f"Status: `{doc['status']}`")
                    with col3:
                        st.markdown(f"Chunks: `{doc['chunk_count']}`")
                    with col4:
                        if st.button("🗑️", key=f"del_{doc['id']}"):
                            del_resp = requests.delete(f"{API_BASE_URL}/documents/{doc['id']}")
                            if del_resp.status_code in [200, 204]:
                                st.success("Deleted!")
                                time.sleep(0.5)
                                st.rerun()
                    st.divider()
            else:
                st.info("No documents currently indexed.")
    except Exception as e:
        st.error(f"Failed to connect to backend: {e}")


elif menu == "Upload Documents":
    st.markdown("## **Upload Knowledge Documents**")
    st.caption("Supports PDF, DOCX, TXT, and Markdown files with automatic page extraction.")

    uploaded_files = st.file_uploader(
        "Choose files",
        type=["pdf", "docx", "txt", "md"],
        accept_multiple_files=True,
    )

    if uploaded_files and st.button("Start Ingestion & Indexing"):
        with st.spinner("Processing documents, extracting text & generating embeddings..."):
            files_payload = [
                ("files", (f.name, f.getvalue(), f.type or "application/octet-stream"))
                for f in uploaded_files
            ]
            try:
                resp = requests.post(f"{API_BASE_URL}/documents/upload", files=files_payload, timeout=60)
                if resp.status_code in [200, 201]:
                    st.success(f"Successfully processed and indexed {len(uploaded_files)} documents!")
                else:
                    st.error(f"Upload failed: {resp.text}")
            except Exception as e:
                st.error(f"Error uploading: {e}")


elif menu == "Web & GitHub Intake":
    st.markdown("## **Web & Repository Ingestion**")
    tab1, tab2 = st.tabs(["🌐 Website URL", "🐙 GitHub Repository"])

    with tab1:
        web_url = st.text_input("Website URL", placeholder="https://example.com/documentation")
        custom_name = st.text_input("Document Label", placeholder="Product Documentation")
        if st.button("Ingest Website"):
            if web_url:
                with st.spinner("Scraping, parsing HTML, and building index..."):
                    try:
                        resp = requests.post(
                            f"{API_BASE_URL}/documents/website",
                            json={"url": web_url, "name": custom_name or None},
                            timeout=30,
                        )
                        if resp.status_code in [200, 201]:
                            st.success("Website ingested successfully!")
                        else:
                            st.error(f"Failed: {resp.text}")
                    except Exception as e:
                        st.error(f"Error: {e}")

    with tab2:
        repo_url = st.text_input("GitHub URL", placeholder="https://github.com/owner/repository")
        branch = st.text_input("Branch", value="main")
        if st.button("Ingest Repository"):
            if repo_url:
                with st.spinner("Fetching code files, extracting AST structures, and indexing..."):
                    try:
                        resp = requests.post(
                            f"{API_BASE_URL}/documents/github",
                            json={"repo_url": repo_url, "branch": branch},
                            timeout=45,
                        )
                        if resp.status_code in [200, 201]:
                            st.success("GitHub repository indexed successfully!")
                        else:
                            st.error(f"Failed: {resp.text}")
                    except Exception as e:
                        st.error(f"Error: {e}")


elif menu == "Settings":
    st.markdown("## **RAG Pipeline & Retrieval Settings**")
    st.slider("Hybrid Search Alpha (0.0 = Sparse BM25, 1.0 = Dense Vector)", 0.0, 1.0, 0.5, 0.05)
    st.slider("Top K Retrieved Chunks", 1, 15, 5)
    st.slider("Minimum Similarity Threshold", 0.1, 0.9, 0.45, 0.05)
    st.selectbox("Generative LLM", ["gemini-2.5-flash", "gemini-4-hydrogen", "gemini-4-neon"])
    st.selectbox("Embedding Model", ["text-embedding-004", "gemini-embedding-2"])
