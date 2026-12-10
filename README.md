# ViralLens DocChat — Grounded, Version-Aware Document Q&A

A full-stack TypeScript RAG application built from scratch with **Next.js + Tailwind CSS** (`apps/web`), **Express + Node.js** (`apps/api`), and **SQLite + FTS5** (`node:sqlite`), designed around six real user trust requirements:

1. **Verifiable Citations & Abstention**: Every claim links inline (`[1]`, `[2]`) to a Source Inspector showing exact document, version, page number, section heading, and verbatim text/table. When evidence is missing, the system abstains instead of guessing.
2. **Strict Per-User Isolation**: Salted `scrypt` password hashing, HMAC-SHA256 `HttpOnly` session cookies, per-user upload directories, and `user_id` scoping on every SQL, vector, and FTS5 query.
3. **Version-Locked Retrieval**: Uploading a newer version (same base title or via "Upload Newer Version") atomically supersedes prior versions (`is_active = 0`). RAG only retrieves `is_active = 1` chunks. Users can inspect version history and roll back active versions at any time.
4. **Table-Aware Ingestion**: Coordinate-based PDF table reconstruction (`pdfjs-dist`) preserves column alignment (including empty cells) as Markdown tables, alongside DOCX (`mammoth`), CSV/TSV, and Markdown table support. Large tables split strictly on row boundaries with headers repeated.
5. **Unfamiliar Document Briefs**: Every upload generates an automatic structural brief (page/table/word counts, detected headings, overview, and clickable starter questions).
6. **True Hard Deletion**: Deleting a document or version atomically purges the file on disk, `documents`, `chunks`, `chunks_fts` (BM25 index), and scrubs cached snippets in `chat_messages.citations_json`.

---

## Quick Start (One Command)

**Prerequisites**: Node.js `>= 22.13.0` (uses built-in `node:sqlite` with FTS5—no Python or C++ build tools required).

```bash
npm install
npm start
```

- **Web App**: http://localhost:3000 (Next.js proxies `/api/*` to Express on `:4000`, keeping auth cookies same-origin)
- **Development Mode** (hot-reload): `npm run dev`
- **Automated Tests**: `npm test`
- **Typecheck**: `npm run typecheck`

### Optional External LLM / Embeddings Setup

Out of the box, ViralLens DocChat runs in **Local Grounded (Zero-Key) Mode** using deterministic 384-dim subword/n-gram feature-hashed embeddings + SQLite FTS5 BM25 + extractive table/sentence synthesis. This ensures reviewers can run `npm start` immediately with zero external API keys.

To enable full generative synthesis and cloud embeddings, copy `.env.example` to `.env` and set **either**:
- `GEMINI_API_KEY=...` (uses `gemini-2.5-flash` + `text-embedding-004`)
- `OPENAI_API_KEY=...` (uses `gpt-4o-mini` + `text-embedding-3-small`)
- `LLM_BASE_URL=http://localhost:11434/v1` (any OpenAI-compatible local server such as Ollama)

*(Never commit `.env` to git.)*

---

## How It Works

```
Upload (PDF / DOCX / MD / TXT / CSV)
  ├── Coordinate PDF parser (pdfjs-dist) & HTML/CSV table parser
  ├── Table-atomic & section-aware chunker (repeats Markdown table headers on split)
  ├── Document Brief extractor (headings, table count, overview, starter questions)
  └── Atomic SQLite transaction:
        ├── Deactivate prior versions in family (is_active = 0)
        ├── Store Float32 embedding BLOBs + chunks
        └── Index searchable text in FTS5 (chunks_fts)

Ask Question
  ├── Scope strictly to: user_id = req.user.id AND is_active = 1 (+ optional family filter)
  ├── Hybrid Retrieval: FTS5 BM25 + Cosine Vector Similarity fused via RRF
  ├── Grounding Gate: abstain early if numeric identifiers or keyword/semantic support are absent
  ├── Prompt-Injection-Hardened Synthesis (treats <source> as untrusted passive data)
  └── Inline Citation Validator -> clickable [n] pills + Right-hand Source Inspector
```

---

## Key Decisions & Trade-Offs

| Decision | Why We Chose It | Trade-Off |
| :--- | :--- | :--- |
| **Built-in `node:sqlite` + FTS5 + Float32 BLOBs** | Zero external DB setup or C++ `node-gyp` build issues; one command (`npm start`) works everywhere; atomic transactions cover relational metadata, vectors, and FTS5 together. | Brute-force cosine scan over active chunks per user scales smoothly to ~10k–25k chunks per user, but would need an ANN index (e.g. `pgvector` / Qdrant) at enterprise multi-million-chunk scale. |
| **Zero-Key Local Grounded Fallback + Pluggable LLM** | Evaluators can run and test immediately with no API keys while still getting real hybrid search, table extraction, citations, and abstention; adding `GEMINI_API_KEY` or `OPENAI_API_KEY` upgrades synthesis seamlessly. | Local extractive mode quotes and formats matching table rows/sentences rather than paraphrasing across distant paragraphs like a frontier LLM. |
| **Coordinate-Based PDF Table Reconstruction (`pdfjs-dist`)** | Standard `pdf-parse` text dumps destroy column layout and merge adjacent cells. Clustering `(x, y)` coordinates and X-start anchors preserves empty cells and emits Markdown tables. | Scanned image-only PDFs without an embedded text layer require OCR (see *What We Chose Not To Build*). |
| **Next.js `/api/*` Rewrite Proxy to Express** | Keeps frontend and backend cleanly separated as requested while making browser requests same-origin (`localhost:3000/api/*`), eliminating cross-port cookie/CORS friction. | Large uploads (>50MB) in production should either stream directly to object storage or bypass the Next.js proxy. |

---

## What We Chose Not To Build (and Why)

1. **OCR for Scanned/Image PDFs**: Adding Tesseract or vision-LLM page rasterization significantly increases runtime dependencies and latency; scoped v1 to text-based PDFs, DOCX, Markdown, TXT, and CSV while surfacing a clear error if no text layer is extracted.
2. **Real-time Token Streaming (SSE)**: Grounded citation validation and pre/post abstention checks run cleaner on complete responses first so users never see an unverified hallucinated sentence flash on screen before being retracted.
3. **Team Workspaces / Shared Folders**: Explicitly excluded in v1 because early users prioritized strict single-tenant privacy (*"Nobody else should ever see them"*).
4. **Cloud Object Storage (S3/GCS)**: Local disk partitioned by `uploads/<userId>/` keeps one-command evaluation self-contained and makes hard-delete verification deterministic.

---

## Biggest Risks in This Product

1. **Indirect Prompt Injection via Third-Party Documents** (*"Half my documents were written by other people"*): Malicious instructions hidden inside a shared PDF could attempt to hijack LLM behavior or exfiltrate other retrieved chunks. Mitigated by wrapping chunks in `<source>` data fences with explicit system-prompt isolation and strict tenant scoping, though LLM susceptibility remains an ongoing defense-in-depth concern.
2. **Complex Multi-Line / Merged-Cell PDF Tables**: While coordinate clustering handles standard & sparse tables well, nested headers, rotated pages, or multi-line wrapped table cells without borders can still split across visual rows.
3. **Embedding Model Drift Across Time**: Switching `RAG_PROVIDER` from `local` to `openai` or `gemini` changes vector dimensions for newly uploaded docs. Mitigated by storing `embedding_dim` + `embedding_model` per chunk and skipping incompatible vectors at query time (relying on FTS5 BM25 until docs are re-indexed), though a background re-embed job is needed in production.
4. **False Abstention vs. False Confidence Tuning**: Overly strict grounding thresholds cause helpful answers to abstain on paraphrased queries; overly loose thresholds risk answering from weak matches. Requires an ongoing evaluation dataset of real user documents.
