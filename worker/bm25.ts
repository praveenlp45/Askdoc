// BM25 implementation for Cloudflare Workers
export interface BM25Doc {
  id: string;
  text: string;
  page_number?: number;
  metadata?: any;
}

export interface BM25Result {
  doc: BM25Doc;
  score: number;
}

export class BM25Index {
  private docs: BM25Doc[] = [];
  private docTokens: string[][] = [];
  private docLengths: number[] = [];
  private avgDocLength: number = 0;
  private df: Map<string, number> = new Map();
  private k1: number = 1.5;
  private b: number = 0.75;

  constructor(docs: BM25Doc[], k1: number = 1.5, b: number = 0.75) {
    this.k1 = k1;
    this.b = b;
    this.buildIndex(docs);
  }

  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1);
  }

  private buildIndex(docs: BM25Doc[]) {
    this.docs = docs;
    let totalLen = 0;

    for (const doc of docs) {
      const tokens = this.tokenize(doc.text);
      this.docTokens.push(tokens);
      this.docLengths.push(tokens.length);
      totalLen += tokens.length;

      const uniqueTokens = new Set(tokens);
      for (const token of uniqueTokens) {
        this.df.set(token, (this.df.get(token) || 0) + 1);
      }
    }

    this.avgDocLength = docs.length > 0 ? totalLen / docs.length : 0;
  }

  public search(query: string, topK: number = 5): BM25Result[] {
    const qTokens = this.tokenize(query);
    if (qTokens.length === 0 || this.docs.length === 0) return [];

    const N = this.docs.length;
    const scores: { doc: BM25Doc; score: number }[] = [];

    for (let i = 0; i < N; i++) {
      let score = 0;
      const dTokens = this.docTokens[i];
      const docLen = this.docLengths[i];

      // Term frequencies in document
      const tfMap = new Map<string, number>();
      for (const t of dTokens) {
        tfMap.set(t, (tfMap.get(t) || 0) + 1);
      }

      for (const qToken of qTokens) {
        const tf = tfMap.get(qToken) || 0;
        if (tf === 0) continue;

        const df = this.df.get(qToken) || 0;
        // IDF with floor of 0
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        const numerator = tf * (this.k1 + 1);
        const denominator = tf + this.k1 * (1 - this.b + this.b * (docLen / (this.avgDocLength || 1)));

        score += idf * (numerator / denominator);
      }

      if (score > 0) {
        scores.push({ doc: this.docs[i], score });
      }
    }

    scores.sort((a, b) => b.score - a.score);
    return scores.slice(0, topK);
  }
}
