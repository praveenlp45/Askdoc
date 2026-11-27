// Pure TypeScript PDF text extractor for Cloudflare Workers (V8 compatible)
export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface ExtractedDocument {
  pageCount: number;
  pages: ExtractedPage[];
  fullText: string;
}

export function extractTextFromPdfBuffer(buffer: ArrayBuffer | Uint8Array): ExtractedDocument {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const textDecoder = new TextDecoder('latin1');
  const rawString = textDecoder.decode(bytes);

  // Strategy 1: Page-aware stream parsing
  const pages: ExtractedPage[] = [];

  // Find page stream blocks (BT ... ET)
  // Look for text operators like (text) Tj, (text) ', [ (text) -10 (more) ] TJ
  const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g;
  let match;
  let pageIndex = 1;
  const pageTexts: string[] = [];

  while ((match = streamRegex.exec(rawString)) !== null) {
    const streamContent = match[1];
    const extractedLines: string[] = [];

    // Find all BT ... ET text blocks
    const btRegex = /BT[\r\n\s]+([\s\S]*?)[\r\n\s]+ET/g;
    let btMatch;

    while ((btMatch = btRegex.exec(streamContent)) !== null) {
      const block = btMatch[1];

      // Match literal strings: (string) Tj or (string) '
      const literalRegex = /\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|'|")/g;
      let litMatch;
      while ((litMatch = literalRegex.exec(block)) !== null) {
        const unescaped = unescapePdfString(litMatch[1]);
        if (unescaped.trim()) {
          extractedLines.push(unescaped);
        }
      }

      // Match array strings: [(str1) 120 (str2)] TJ
      const arrayRegex = /\[((?:[^\[\]]|\\.)*)\]\s*TJ/g;
      let arrMatch;
      while ((arrMatch = arrayRegex.exec(block)) !== null) {
        const arrayBody = arrMatch[1];
        const innerLitRegex = /\(((?:[^()\\]|\\.)*)\)/g;
        let innerMatch;
        let lineAcc = '';
        while ((innerMatch = innerLitRegex.exec(arrayBody)) !== null) {
          lineAcc += unescapePdfString(innerMatch[1]);
        }
        if (lineAcc.trim()) {
          extractedLines.push(lineAcc);
        }
      }
    }

    if (extractedLines.length > 0) {
      pageTexts.push(extractedLines.join('\n'));
    }
  }

  if (pageTexts.length > 0) {
    for (let i = 0; i < pageTexts.length; i++) {
      pages.push({
        pageNumber: i + 1,
        text: pageTexts[i],
      });
    }
  } else {
    // Fallback: search for any visible literal strings throughout the PDF
    const fallbackLines: string[] = [];
    const generalLiteralRegex = /\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|'|"|T\*)/g;
    let genMatch;
    while ((genMatch = generalLiteralRegex.exec(rawString)) !== null) {
      const unescaped = unescapePdfString(genMatch[1]);
      if (unescaped.trim().length > 1) {
        fallbackLines.push(unescaped);
      }
    }

    if (fallbackLines.length > 0) {
      pages.push({
        pageNumber: 1,
        text: fallbackLines.join('\n'),
      });
    } else {
      // Last resort: Clean printable ASCII text extraction
      const printable = rawString
        .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      pages.push({
        pageNumber: 1,
        text: printable.slice(0, 10000),
      });
    }
  }

  const fullText = pages.map((p) => p.text).join('\n\n');

  return {
    pageCount: pages.length,
    pages,
    fullText,
  };
}

function unescapePdfString(str: string): string {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\b/g, '\b')
    .replace(/\\f/g, '\f')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}
