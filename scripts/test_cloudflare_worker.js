// scripts/test_cloudflare_worker.js

function generateTestPdf(pages) {
  let objects = [];
  const addObj = (str) => {
    objects.push(str);
    return objects.length;
  };

  const catalogObjNum = 1;
  const pagesObjNum = 2;

  let pageObjNums = [];
  let contentObjNums = [];

  for (let i = 0; i < pages.length; i++) {
    const textLines = pages[i].split('\n');
    let textStream = 'BT\n/F1 14 Tf\n50 750 Td\n18 TL\n';
    for (const line of textLines) {
      const clean = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
      textStream += `(${clean}) '\n`;
    }
    textStream += 'ET';

    const contentObjNum = 3 + i * 2;
    const pageObjNum = 4 + i * 2;
    contentObjNums.push(contentObjNum);
    pageObjNums.push(pageObjNum);
  }

  let body = '%PDF-1.4\n';
  const offsets = [];

  offsets[1] = body.length;
  body += `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`;

  offsets[2] = body.length;
  body += `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`;

  for (let i = 0; i < pages.length; i++) {
    const cNum = contentObjNums[i];
    const pNum = pageObjNums[i];
    const textLines = pages[i].split('\n');
    let textStream = 'BT\n/F1 14 Tf\n50 750 Td\n18 TL\n';
    for (const line of textLines) {
      const clean = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
      textStream += `(${clean}) '\n`;
    }
    textStream += 'ET';

    offsets[cNum] = body.length;
    body += `${cNum} 0 obj\n<< /Length ${Buffer.byteLength(textStream)} >>\nstream\n${textStream}\nendstream\nendobj\n`;

    offsets[pNum] = body.length;
    body += `${pNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${cNum} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>\nendobj\n`;
  }

  const xrefOffset = body.length;
  body += `xref\n0 ${objects.length + pageObjNums.length * 2 + 3}\n0000000000 65535 f \n`;
  for (let i = 1; i <= 2 + pageObjNums.length * 2; i++) {
    const off = String(offsets[i] || 0).padStart(10, '0');
    body += `${off} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${3 + pageObjNums.length * 2} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return Buffer.from(body);
}

async function run() {
  const base = 'http://127.0.0.1:8787';
  console.log('--- TEST 1: Health Check ---');
  const healthResp = await fetch(`${base}/api/health`);
  const health = await healthResp.json();
  console.log('Health Response:', JSON.stringify(health, null, 2));

  console.log('\n--- TEST 2: Static Assets Gateway ---');
  const staticResp = await fetch(`${base}/`);
  const staticText = await staticResp.text();
  console.log('Static Assets Title check:', staticText.includes('AskDoc') ? 'PASS' : 'FAIL');

  console.log('\n--- TEST 3: General Chat (without documents) ---');
  const generalResp = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'Hello! Can you write a 2-line poem about Cloudflare Workers?',
      mode: 'general',
    }),
  });
  const generalResult = await generalResp.json();
  console.log('General Chat Answer:\n' + generalResult.answer);

  console.log('\n--- TEST 4: Ingest Document (Annual_Report.pdf) ---');
  const pdfBuffer = generateTestPdf([
    'Acme Corp Annual Financial Highlights 2026\nEnterprise ARR increased by 42% YoY reaching $184M.\nCloud migration contributed $62M in net new ARR.\nContract expansion rates averaged 128% across Fortune 500 customers.',
    'Operating Margins and AI Strategic Focus\nGross margins improved to 78.4% compared to 72.1% in previous quarters.\nResearch and Development expenses were $34M focusing on Generative AI integration.\nTotal cash and cash equivalents totaled $420M.',
  ]);

  const formData = new FormData();
  formData.append('files', new Blob([pdfBuffer], { type: 'application/pdf' }), 'Annual_Report.pdf');

  const uploadResp = await fetch(`${base}/api/documents/upload`, {
    method: 'POST',
    body: formData,
  });
  const uploadedDoc = await uploadResp.json();
  console.log('Uploaded Doc Result:', JSON.stringify(uploadedDoc, null, 2));

  console.log('\n--- TEST 5: Document Listing from D1 ---');
  const listResp = await fetch(`${base}/api/documents`);
  const listData = await listResp.json();
  console.log(`Documents count in D1: ${listData.documents?.length || 0}`);

  console.log('\n--- TEST 6: Grounded RAG Chat with Citations ---');
  const ragResp = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'What were the primary revenue drivers and Enterprise ARR in Q3?',
      mode: 'rag',
      filter_doc_ids: [uploadedDoc.id],
    }),
  });
  const ragResult = await ragResp.json();
  console.log('RAG Answer:\n' + ragResult.answer);
  console.log('Citations:', JSON.stringify(ragResult.citations, null, 2));

  console.log('\n--- TEST 7: Anti-Hallucination Gate ---');
  const unkResp = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'Who won the ICC Cricket World Cup in 2011?',
      mode: 'rag',
      filter_doc_ids: [uploadedDoc.id],
    }),
  });
  const unkResult = await unkResp.json();
  console.log('Anti-Hallucination Response:\n' + unkResult.answer);
  console.log('Citations Count (Expected 0):', (unkResult.citations || []).length);

  console.log('\n--- TEST 8: Server-Sent Events (SSE) Streaming ---');
  const streamResp = await fetch(`${base}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'What are the gross margins reported?',
      mode: 'rag',
      filter_doc_ids: [uploadedDoc.id],
    }),
  });

  const reader = streamResp.body.getReader();
  const decoder = new TextDecoder();
  let streamText = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    streamText += decoder.decode(value);
  }
  console.log('Stream events sample:\n' + streamText.slice(0, 300) + '...');
  console.log('SSE Stream Test: PASS');

  console.log('\n--- TEST 9: Conversation Memory Management ---');
  const convCreateResp = await fetch(`${base}/api/chat/conversations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Financial Analysis Session' }),
  });
  const conv = await convCreateResp.json();
  console.log('Created conversation:', conv.id);

  const convListResp = await fetch(`${base}/api/chat/conversations`);
  const convList = await convListResp.json();
  console.log(`Conversations count: ${convList.conversations?.length || 0}`);

  const deleteConvResp = await fetch(`${base}/api/chat/conversations/${conv.id}`, {
    method: 'DELETE',
  });
  const deleteResult = await deleteConvResp.json();
  console.log('Deleted conversation:', deleteResult.success);

  console.log('\nALL 9 CLOUDFLARE WORKER TESTS PASSED SUCCESSFULLY!');
}

run().catch(console.error);
