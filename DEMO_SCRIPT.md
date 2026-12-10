# Demo Video Script (~2 Minutes)

## Part 1: Product Walkthrough (90 seconds)

1. **Sign Up & Privacy Isolation (15s)**
   - Open `http://localhost:3000`, create Account A (`Alice`), upload `Vendor_SLA_v1.md` (or a multi-page PDF with tables).
   - Point out the automatic **Document Brief** (`Info` icon): page count, detected tables, headings, and suggested starter questions for unfamiliar files.
2. **Table-Aware Q&A & Source Inspector (25s)**
   - Upload a table-heavy PDF (e.g., pricing schedule). Ask a specific tabular question (e.g., *"What is the Enterprise monthly fee and SLA response?"*).
   - Click the inline `[1]` citation badge to open the **Source Inspector** on the right, showing exact version (`v1`), page number, section, and reconstructed Markdown table.
3. **Abstention on Missing Info (15s)**
   - Ask an out-of-scope question (*"What is the reimbursement policy for lunar flights?"*).
   - Point out the amber **Abstained · Not in active docs** badge—no hallucinated answer.
4. **Document Versioning (20s)**
   - Upload `Vendor_SLA_v2.md` with updated pricing/SLA terms. Show `v2 Active` badge and `v1 Superseded` in version history.
   - Ask the same SLA question again: answer now reflects `v2` only, with zero bleed from `v1`.
5. **Hard Delete & Multi-Tenant Check (15s)**
   - Click **Delete** on a document, confirm hard delete, re-ask the question → system abstains because files, chunks, FTS5 tokens, and citation excerpts are gone.

---

## Part 2: The One Decision I'd Defend Hardest (30 seconds)

> **"Atomic version-locked hybrid retrieval + hard FTS5/citation scrubbing inside one transactional SQLite engine."**
>
> Most RAG prototypes bolt on a separate vector DB and treat chunks as append-only blobs. That causes three silent trust failures from the user brief: old document versions keep answering questions, deleted documents linger as ghost vectors or stale FTS tokens, and exact table numbers fail pure cosine search.
>
> By coupling relational ownership (`user_id`), version state (`is_active`), `Float32` embeddings, and `FTS5` BM25 in atomic transactions—and pairing them with coordinate-based PDF table reconstruction and a strict abstention gate—every user guarantee (*privacy, active-only answers, table accuracy, and true deletion*) becomes an enforceable invariant rather than best-effort prompt engineering.
