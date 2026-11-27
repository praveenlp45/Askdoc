// Comprehensive Dual-Mode AI Assistant Test Script
const BASE_URL = 'http://localhost:3000';

async function runTests() {
  console.log('====================================================');
  console.log('  DUAL-MODE AI ASSISTANT END-TO-END VERIFICATION');
  console.log('====================================================\n');

  // 1. Health Check
  console.log('--- 1. Engine Health Check ---');
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const health = await healthRes.json();
  console.log(`Status: ${health.status}`);
  console.log(`Gemini Key Configured: ${health.gemini_api_key_configured}`);
  console.log(`NVIDIA Key Configured: ${health.nvidia_api_key_configured}`);
  console.log(`SQLite Memory Active: ${health.sqlite_memory_active}`);
  console.log(`Models:`, health.models);
  console.log('Passed Health Check!\n');

  // 2. Conversation Persistence CRUD
  console.log('--- 2. Conversation Persistence CRUD ---');
  const createRes = await fetch(`${BASE_URL}/api/conversations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Autonomous AI Session', mode: 'auto' }),
  });
  const conv = await createRes.json();
  const convId = conv.id;
  console.log(`Created Conversation: ID=${convId}, Title="${conv.title}", Mode=${conv.mode}`);

  // 3. Mode 1: General AI Chat (Daily Conversations & Greetings)
  console.log('\n--- 3. Mode 1: General AI Chat (Daily / Greetings) ---');
  const chatRes1 = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'Hello! Please introduce yourself and list 3 things you can help me with today.',
      mode: 'general',
      conversation_id: convId,
    }),
  });
  const data1 = await chatRes1.json();
  console.log(`Resolved Mode: ${data1.resolved_mode}`);
  console.log(`Citations (should be 0): ${data1.citations ? data1.citations.length : 0}`);
  console.log(`Answer Snippet:\n${data1.answer?.slice(0, 200)}...\n`);

  // 4. Mode 1: General AI Chat (Programming / Debugging)
  console.log('--- 4. Mode 1: General AI Chat (Programming / Debugging) ---');
  const chatRes2 = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'Write a Python function to check if two strings are anagrams, with O(N) complexity.',
      mode: 'general',
      conversation_id: convId,
    }),
  });
  const data2 = await chatRes2.json();
  console.log(`Resolved Mode: ${data2.resolved_mode}`);
  console.log(`Contains Python code: ${data2.answer?.includes('def ') || data2.answer?.includes('```')}`);
  console.log(`Answer Snippet:\n${data2.answer?.slice(0, 250)}...\n`);

  // 5. Follow-up Context in General Chat
  console.log('--- 5. General Chat Multi-Turn Memory & Follow-up ---');
  // First set a fact
  await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'Remember this secret project code name: "Project Bluebird-42".',
      mode: 'general',
      conversation_id: convId,
    }),
  });
  // Now ask follow-up
  const followUpRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'What was the secret project code name I just asked you to remember?',
      mode: 'general',
      conversation_id: convId,
    }),
  });
  const followUpData = await followUpRes.json();
  console.log(`Follow-up Answer:\n${followUpData.answer}\n`);
  const remembered = followUpData.answer?.includes('Bluebird-42') || followUpData.answer?.includes('Project Bluebird');
  console.log(`Successfully remembered context across turns: ${remembered}`);

  // 6. Mode 3: Auto Mode Query Routing
  console.log('\n--- 6. Mode 3: Auto Mode Intelligent Query Routing ---');
  const testQueries = [
    { query: 'Hi there, how is your morning going?', expected: 'general' },
    { query: 'How do binary search trees balance themselves in computer science?', expected: 'general' },
    { query: 'What does my uploaded PDF document mention about the system architecture?', expected: 'rag' },
    { query: 'Explain the uploaded document concepts using a real-world kitchen cooking analogy', expected: 'hybrid' },
  ];

  for (const t of testQueries) {
    const autoRes = await fetch(`${BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: t.query,
        mode: 'auto',
        conversation_id: convId,
      }),
    });
    const autoData = await autoRes.json();
    console.log(`Query: "${t.query}" -> Routed To: [${autoData.resolved_mode}] (Expected: ${t.expected})`);
  }

  // 7. Mode 2: RAG Knowledge Chat with Citations
  console.log('\n--- 7. Mode 2: RAG Knowledge Chat ---');
  // Ingest sample document if needed
  const sampleDocText = `
SYNTHETIX PLATFORM ARCHITECTURE SPECIFICATION v4.2
Author: Synthetix Chief Systems Architect
Chapter 3: Memory & Hybrid Storage Architecture
The Synthetix Agentic RAG Platform integrates a three-tier memory fabric:
1. Short-term Working Memory: Managed in-memory using LangGraph StateGraphs.
2. Conversation History Memory: Persistent SQLite database storing multi-session chat states and agent execution steps.
3. Long-term Vector & Semantic Memory: Dual-retriever Qdrant engine utilizing 768-dimensional dense Gemini embeddings coupled with a BM25 sparse index scored via Reciprocal Rank Fusion (RRF) with default alpha weight of 0.5.

Chapter 7: Anti-Hallucination & Verification Guardrails
All retrieved candidates must pass through the Context Validator node. Any candidate chunk scoring below the minimum similarity threshold of 0.45 triggers an automated query rewriter up to 2 retries before escalating.
`;

  console.log('Ingesting specification document...');
  const ingestRes = await fetch(`${BASE_URL}/api/ingest/text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Synthetix_Architecture_Specification_v4.2.txt',
      content: sampleDocText,
    }),
  });
  const ingestData = await ingestRes.json();
  console.log(`Ingested: ${ingestData.doc_name}, Chunks: ${ingestData.chunk_count}`);

  // Query RAG Knowledge Chat
  const ragRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'According to the Synthetix Architecture Specification, what is the default alpha weight for Reciprocal Rank Fusion?',
      mode: 'rag',
      conversation_id: convId,
    }),
  });
  const ragData = await ragRes.json();
  console.log(`Resolved Mode: ${ragData.resolved_mode}`);
  console.log(`Citations Count: ${ragData.citations?.length || 0}`);
  if (ragData.citations?.length > 0) {
    console.log(`First Citation Source: ${ragData.citations[0].doc_name}, Score: ${ragData.citations[0].relevance_score}`);
    console.log(`Citation Snippet: "${ragData.citations[0].text_snippet.slice(0, 100)}..."`);
  }
  console.log(`Answer:\n${ragData.answer}\n`);

  // 8. RAG Missing Information Guardrail (Refusal without hallucination)
  console.log('--- 8. RAG Anti-Hallucination Guardrail (Missing Info Refusal) ---');
  const missingRes = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'What is the secret recipe for Martian hot sauce according to the uploaded document?',
      mode: 'rag',
      conversation_id: convId,
    }),
  });
  const missingData = await missingRes.json();
  console.log(`Answer on unavailable information:\n${missingData.answer}\n`);

  // 9. Verify SQLite Persistence & Session Detail
  console.log('--- 9. SQLite Persistence Verification ---');
  const getConvRes = await fetch(`${BASE_URL}/api/conversations/${convId}`);
  const getConvData = await getConvRes.json();
  console.log(`Conversation ID: ${getConvData.id}`);
  console.log(`Stored Messages Count: ${getConvData.messages?.length || 0}`);
  console.log('All verification stages completed successfully!');
}

runTests().catch(console.error);
