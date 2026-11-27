# AskDoc — Cloudflare Deployment Guide

**DevOps & Deployment Manual**  
**Target Environment**: Cloudflare Free-Tier Platform  
**Architecture**: Cloudflare Workers + Static Assets + D1 + R2 + Vectorize  

---

## 1. Prerequisites & Account Setup

- **Cloudflare Account ID**: `73406731ba656397f3e71b00231ad932`
- **Authenticated Identity**: `dsadevpraveen@gmail.com`
- **Node.js**: Version 22+ installed
- **Wrangler**: `v4.168.0` installed

---

## 2. Resource Provisioning Steps

### 2.1 Provision D1 Database (`askdoc-db`)
Execute in terminal:
```bash
npx wrangler d1 create askdoc-db
```
*Note the returned `database_id` and update `wrangler.jsonc`.*

Apply the database schema:
```bash
npx wrangler d1 execute askdoc-db --file=./worker/schema.sql --remote
```

For local testing:
```bash
npx wrangler d1 execute askdoc-db --file=./worker/schema.sql --local
```

### 2.2 Provision R2 Bucket (`askdoc-documents`)
Execute in terminal:
```bash
npx wrangler r2 bucket create askdoc-documents
```

### 2.3 Provision Vectorize Index (`askdoc-index`)
Create a 768-dimensional Vectorize index with cosine distance metric matching Gemini `gemini-embedding-001`:
```bash
npx wrangler vectorize create askdoc-index --dimensions=768 --metric=cosine
```

---

## 3. Secret Configuration

Securely store your Google Gemini API key inside the Cloudflare Worker:
```bash
npx wrangler secret put GEMINI_API_KEY
```
*(Enter your Gemini API key when prompted).*

For local development, store it in `.dev.vars`:
```ini
GEMINI_API_KEY=your_gemini_api_key_here
```

---

## 4. Building the Frontend & Deploying

### 4.1 Compile the React 19 Frontend
```bash
npm run build
```
This produces the optimized client distribution inside the `./dist` directory.

### 4.2 Deploy the Cloudflare Worker with Static Assets
```bash
npx wrangler deploy
```

Upon successful deployment, Wrangler outputs the public edge URL:
```
https://askdoc-rag.<your-subdomain>.workers.dev
```

---

## 5. Local Emulation & Testing
To test the complete stack locally using Wrangler's Miniflare runtime:
```bash
npx wrangler dev
```
Open `http://localhost:8787` to interact with the local Cloudflare Worker environment.
