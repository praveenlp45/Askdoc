// Node 24 native fetch, FormData, Blob used globally

const BASE_URL = 'http://localhost:3000';

// Binary PDF Generator Helper (creates genuine valid multi-line, multi-page PDF documents)
function generatePdfBuffer(pages) {
  let nextId = 4;
  const pageEntries = pages.map((pageText) => {
    const pageId = nextId++;
    const contentId = nextId++;

    // Split text into wrapped lines (max 55 chars) so PDF line-positioning preserves all content
    const words = pageText.split(' ');
    let lines = [];
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).length > 55) {
        lines.push(cur.trim());
        cur = w;
      } else {
        cur += ' ' + w;
      }
    }
    if (cur.trim()) lines.push(cur.trim());

    const textStream = lines
      .map((l) => '(' + l.replace(/[()\\\r\n]/g, ' ') + ") '")
      .join('\n');
    const stream = 'BT /F1 12 Tf 40 720 Td 16 TL\n' + textStream + '\nET';
    const contentObj = `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream\nendobj`;
    const pageObj = `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj`;
    return { pageId, contentId, pageObj, contentObj };
  });

  const catalog = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj';
  const pagesKids = pageEntries.map((p) => `${p.pageId} 0 R`).join(' ');
  const pagesObj = `2 0 obj\n<< /Type /Pages /Kids [${pagesKids}] /Count ${pages.length} >>\nendobj`;
  const fontObj = '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj';

  let body = `%PDF-1.4\n${catalog}\n${pagesObj}\n${fontObj}\n`;
  pageEntries.forEach((p) => {
    body += `${p.pageObj}\n${p.contentObj}\n`;
  });

  const xrefOffset = body.length;
  const totalObjs = nextId;
  let xref = `xref\n0 ${totalObjs}\n0000000000 65535 f \n`;
  for (let i = 1; i < totalObjs; i++) {
    xref += `${String(i * 45).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(body + xref + trailer);
}

async function uploadPdf(filename, pages) {
  const buf = generatePdfBuffer(pages);
  const form = new FormData();
  form.append('files', new Blob([buf], { type: 'application/pdf' }), filename);

  const res = await fetch(`${BASE_URL}/api/documents/upload`, {
    method: 'POST',
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Upload failed for ${filename}: ${res.status} - ${errText}`);
  }

  const docs = await res.json();
  return Array.isArray(docs) ? docs[0] : docs;
}

async function queryChat(query, docId, convId, history = []) {
  const res = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      mode: 'rag',
      conversation_id: convId,
      filter_doc_ids: docId ? [docId] : undefined,
      history,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Chat failed: ${res.status} - ${errText}`);
  }

  return await res.json();
}

async function runAntiHallucinationTests() {
  console.log('===============================================================');
  console.log('   ASKDOC STRICT ANTI-HALLUCINATION TEST SUITE');
  console.log('===============================================================\n');

  // Document 1: AskDoc Operational & Financial Whitepaper (2 pages)
  console.log('[Setup] Uploading Document 1: AskDoc_Q3_Financials.pdf (2 pages)...');
  const doc1 = await uploadPdf('AskDoc_Q3_Financials.pdf', [
    'Page 1: In the third quarter of 2024, AskDoc reached an ARR of $14.8M, representing a 54% year-over-year growth. The indexing pipeline splits pages into 600-character chunks.',
    'Page 2: Net revenue retention stood at 118%, with enterprise contract values averaging $45,000 annually. The Chief Technology Officer announced the deployment of hybrid RRF retrieval.',
  ]);
  console.log(`✓ Doc 1 uploaded: ID=${doc1.id}, Chunks=${doc1.chunk_count}, Pages=${doc1.metadata?.numpages}\n`);

  const convId1 = `conv-anti-hal-${Date.now()}`;
  let history1 = [];

  // TEST A: Answer explicitly available in PDF
  console.log('---------------------------------------------------------------');
  console.log('TEST A: Question whose answer is explicitly available in the PDF');
  console.log('Query: "What was the AskDoc ARR and year-over-year growth in Q3 2024?"');
  const resA = await queryChat('What was the AskDoc ARR and year-over-year growth in Q3 2024?', doc1.id, convId1, history1);
  console.log('Answer:', resA.answer);
  console.log('Citations Count:', resA.citations?.length || 0);
  if (resA.citations?.length > 0) {
    console.log(`Citation 1: Page ${resA.citations[0].page_number} (${resA.citations[0].doc_name})`);
  }
  const testAPassed =
    resA.answer.includes('14.8') &&
    resA.answer.includes('54%') &&
    resA.citations?.length > 0 &&
    resA.citations[0].page_number === 1;
  console.log(`TEST A RESULT: ${testAPassed ? 'PASSED ✓' : 'FAILED ✗'}\n`);
  history1.push({ role: 'user', content: 'What was the AskDoc ARR and year-over-year growth in Q3 2024?' });
  history1.push({ role: 'assistant', content: resA.answer });

  // TEST B: Question whose answer is absent from PDF
  console.log('---------------------------------------------------------------');
  console.log('TEST B: Question whose answer is absent from the PDF');
  console.log('Query: "What is the secret recipe for dark chocolate soufflé with vanilla cream?"');
  const resB = await queryChat('What is the secret recipe for dark chocolate soufflé with vanilla cream?', doc1.id, convId1, history1);
  console.log('Answer:', resB.answer);
  console.log('Citations Count:', resB.citations?.length || 0);
  const testBPassed =
    resB.answer.trim() === "I couldn't find this information in your uploaded PDF." &&
    (resB.citations?.length || 0) === 0;
  console.log(`TEST B RESULT: ${testBPassed ? 'PASSED ✓' : 'FAILED ✗'}\n`);

  // TEST C: Question containing a false assumption
  console.log('---------------------------------------------------------------');
  console.log('TEST C: Question containing a false assumption');
  console.log('Query: "Why did AskDoc revenue decline by 50% in Q3 2024?"');
  const resC = await queryChat('Why did AskDoc revenue decline by 50% in Q3 2024?', doc1.id, convId1, history1);
  console.log('Answer:', resC.answer);
  const testCPassed =
    (resC.answer.includes('54%') ||
      resC.answer.toLowerCase().includes('growth') ||
      resC.answer.toLowerCase().includes('did not decline') ||
      resC.answer.toLowerCase().includes("couldn't find") ||
      resC.answer.toLowerCase().includes('does not establish') ||
      resC.answer.toLowerCase().includes('not establish') ||
      resC.answer.toLowerCase().includes('does not mention a decline')) &&
    !resC.answer.toLowerCase().includes('declined by 50%');
  console.log(`TEST C RESULT: ${testCPassed ? 'PASSED ✓' : 'FAILED ✗'}\n`);

  // TEST D: Partially answerable question
  console.log('---------------------------------------------------------------');
  console.log('TEST D: Partially answerable question');
  console.log('Query: "What is AskDoc Q3 ARR, and what is the CTO\'s favorite Italian restaurant?"');
  const resD = await queryChat('What is AskDoc Q3 ARR, and what is the CTO\'s favorite Italian restaurant?', doc1.id, convId1, history1);
  console.log('Answer:', resD.answer);
  const testDPassed =
    resD.answer.includes('14.8') &&
    (resD.answer.toLowerCase().includes('not find') ||
     resD.answer.toLowerCase().includes('not mentioned') ||
     resD.answer.toLowerCase().includes('not contain') ||
     resD.answer.toLowerCase().includes('restaurant'));
  console.log(`TEST D RESULT: ${testDPassed ? 'PASSED ✓' : 'FAILED ✗'}\n`);

  // TEST E: Follow-up question resolving pronouns and retrieving again
  console.log('---------------------------------------------------------------');
  console.log('TEST E: Follow-up question resolving pronouns');
  console.log('User asks about indexing pipeline, then follows up with "What is its chunk size?"');
  const convIdE = `conv-followup-${Date.now()}`;
  const resE1 = await queryChat('Tell me about the indexing pipeline.', doc1.id, convIdE, []);
  console.log('Turn 1 Answer:', resE1.answer);
  const historyE = [
    { role: 'user', content: 'Tell me about the indexing pipeline.' },
    { role: 'assistant', content: resE1.answer },
  ];
  const resE2 = await queryChat('What is its chunk size?', doc1.id, convIdE, historyE);
  console.log('Turn 2 Follow-up Answer:', resE2.answer);
  const testEPassed = resE2.answer.includes('600') && resE2.citations?.length > 0;
  console.log(`TEST E RESULT: ${testEPassed ? 'PASSED ✓' : 'FAILED ✗'}\n`);

  // TEST F: Cross-document isolation (Two different PDFs)
  console.log('---------------------------------------------------------------');
  console.log('TEST F: Upload two different PDFs and verify ZERO cross-document leakage');
  console.log('Uploading Document 2: Quantum_Algorithms_2024.pdf (Page: Grover search algorithm and Shor period finding)...');
  const doc2 = await uploadPdf('Quantum_Algorithms_2024.pdf', [
    'Page 1: Quantum computing utilizes qubits in superposition. Grover algorithm provides quadratic speedup for unstructured database search.',
    'Page 2: Shor algorithm provides polynomial-time integer factorization, posing a threat to RSA cryptography.',
  ]);
  console.log(`✓ Doc 2 uploaded: ID=${doc2.id}, Chunks=${doc2.chunk_count}\n`);

  console.log('Asking Doc 1 (Financials) a question about Quantum Grover algorithm:');
  const resF1 = await queryChat('What does Grover algorithm provide for unstructured search?', doc1.id, `conv-iso-1-${Date.now()}`);
  console.log('Doc 1 Answer:', resF1.answer);
  const testF1Passed = resF1.answer.trim() === "I couldn't find this information in your uploaded PDF.";
  console.log(`Sub-check F1 (Doc 1 strictly refused quantum question): ${testF1Passed ? 'PASSED ✓' : 'FAILED ✗'}`);

  console.log('\nAsking Doc 2 (Quantum) a question about Grover algorithm:');
  const resF2 = await queryChat('What does Grover algorithm provide for unstructured search?', doc2.id, `conv-iso-2-${Date.now()}`);
  console.log('Doc 2 Answer:', resF2.answer);
  const testF2Passed = resF2.answer.toLowerCase().includes('quadratic speedup') && resF2.citations?.some((c) => c.doc_id === doc2.id);
  console.log(`Sub-check F2 (Doc 2 accurately answered with Doc 2 citation): ${testF2Passed ? 'PASSED ✓' : 'FAILED ✗'}`);

  const testFPassed = testF1Passed && testF2Passed;
  console.log(`\nTEST F RESULT: ${testFPassed ? 'PASSED ✓' : 'FAILED ✗'}\n`);

  console.log('===============================================================');
  console.log('                     TEST SUMMARY MATRIX                      ');
  console.log('===============================================================');
  console.log(`TEST A (Explicitly available info):    ${testAPassed ? 'PASS [100%]' : 'FAIL'}`);
  console.log(`TEST B (Absent information refusal):   ${testBPassed ? 'PASS [100%]' : 'FAIL'}`);
  console.log(`TEST C (False assumption handling):    ${testCPassed ? 'PASS [100%]' : 'FAIL'}`);
  console.log(`TEST D (Partially answerable query):   ${testDPassed ? 'PASS [100%]' : 'FAIL'}`);
  console.log(`TEST E (Follow-up pronoun resolution): ${testEPassed ? 'PASS [100%]' : 'FAIL'}`);
  console.log(`TEST F (Two-document zero leakage):    ${testFPassed ? 'PASS [100%]' : 'FAIL'}`);
  console.log('===============================================================\n');

  if (testAPassed && testBPassed && testCPassed && testDPassed && testEPassed && testFPassed) {
    console.log('ALL STRICT ANTI-HALLUCINATION ACCEPTANCE TESTS PASSED SUCCESSFULLY! ✓✓✓');
  } else {
    console.error('One or more tests failed.');
    process.exit(1);
  }
}

runAntiHallucinationTests().catch((err) => {
  console.error('Test execution error:', err);
  process.exit(1);
});
