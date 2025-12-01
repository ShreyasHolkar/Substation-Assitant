// backend/src/services/embeddingsService.js
const path = require("path");
const { randomUUID } = require("crypto");
const axios = require("axios");
const db = require("../db/sqlite");
//const reranker = require("./rerankerService"); // optional reranker

/**
 * generateEmbeddings(texts: string[]) -> Promise<number[][]>
 * Calls local Python embedding service at http://127.0.0.1:8001/embed
 */
async function generateEmbeddings(texts) {
  if (!Array.isArray(texts) || texts.length === 0) return [];

  try {
    const resp = await axios.post(
      "http://127.0.0.1:8001/embed",
      { texts },
      { timeout: 120000 }
    );

    if (resp && resp.data && Array.isArray(resp.data.embeddings)) {
      return resp.data.embeddings;
    } else {
      throw new Error("Invalid embedding service response");
    }
  } catch (err) {
    console.error("Error calling local embedding service:", err.message || err);
    // Fallback: deterministic small vectors (development only)
    return texts.map((t, i) =>
      Array.from({ length: 384 }, (_, j) => Math.sin(i + j) * 0.001)
    );
  }
}

/** crude token estimator */
function estimateTokenCount(text) {
  return Math.max(1, Math.round(text.split(/\s+/).length * 1.3));
}

/** cosine similarity */
function cosineSim(a, b) {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-12);
}

/**
 * Sentence-aware chunking:
 * - Split text into sentences (simple regex)
 * - Pack sentences into chunks until words >= chunkSizeWords, with optional overlap by sentences
 */
function chunkText(text, chunkSizeWords = 100, overlapSentences = 1) {
  if (!text || typeof text !== "string") return [];

  // naive sentence splitter (keeps abbreviations simple)
  const sentences = text
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"']|•|—|$)/g)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks = [];
  let current = [];
  let currentWordCount = 0;

  function flushCurrent() {
    if (current.length === 0) return;
    const chunkStr = current.join(" ");
    chunks.push({
      text: chunkStr,
      token_count: estimateTokenCount(chunkStr),
    });
    current = [];
    currentWordCount = 0;
  }

  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    const wc = s.split(/\s+/).filter(Boolean).length;
    if (currentWordCount + wc <= chunkSizeWords) {
      current.push(s);
      currentWordCount += wc;
    } else {
      // if current is empty (single sentence longer than chunk size), still push it
      if (current.length === 0) {
        current.push(s);
        flushCurrent();
      } else {
        // flush, then start new chunk; apply sentence overlap
        flushCurrent();
        const overlapStart = Math.max(0, i - overlapSentences);
        // start new current with last overlap sentences
        current = sentences.slice(overlapStart, i + 1);
        currentWordCount = current.join(" ").split(/\s+/).filter(Boolean).length;
      }
    }
  }
  flushCurrent();

  // if no chunks (short text) create one
  if (chunks.length === 0 && text.trim().length > 0) {
    chunks.push({ text: text.trim(), token_count: estimateTokenCount(text) });
  }

  return chunks;
}

/** Insert document and chunks into DB and return metadata */
async function ingestDocument({ title, source, fullText, tags = null }) {
  const docId = randomUUID();
  const insertDoc = db.prepare(
    `INSERT INTO documents (id, title, source, tags) VALUES (?, ?, ?, ?)`
  );
  insertDoc.run(docId, title || null, source || null, tags || null);

  const chunks = chunkText(fullText, 100, 1);

  // generate embeddings in batches
  const batchSize = 32;
  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const texts = batch.map((c) => c.text);
    const embeddings = await generateEmbeddings(texts);

    const insertChunk = db.prepare(
      `INSERT INTO doc_chunks (id, document_id, chunk_index, text, embedding, token_count) VALUES (?, ?, ?, ?, ?, ?)`
    );

    for (let j = 0; j < batch.length; j++) {
      const chunkId = randomUUID();
      insertChunk.run(
        chunkId,
        docId,
        i + j,
        batch[j].text,
        JSON.stringify(embeddings[j]),
        batch[j].token_count
      );
    }
  }

  return { documentId: docId, chunkCount: chunks.length };
}

/**
 * retrieveTopK({ query, k=4, filterTags=null, rerank=false })
 * - if rerank=true, will request reranker to re-score the candidates (expensive).
 */
async function retrieveTopK({ query, k = 4, filterTags = null, rerank = false }) {
  if (!query || typeof query !== "string") return [];

  const qVecs = await generateEmbeddings([query]);
  const qVec = qVecs[0];

  let rows;
  if (!filterTags || filterTags.length === 0) {
    rows = db
      .prepare(`SELECT id, document_id, chunk_index, text, embedding FROM doc_chunks`)
      .all();
  } else {
    const conditions = filterTags.map((t) => `d.tags LIKE ?`).join(" OR ");
    const params = filterTags.map((t) => `%${t}%`);
    const sql = `
      SELECT dc.id, dc.document_id, dc.chunk_index, dc.text, dc.embedding
      FROM doc_chunks dc
      JOIN documents d ON dc.document_id = d.id
      WHERE (${conditions})
    `;
    rows = db.prepare(sql).all(...params);
  }

  if (!rows || rows.length === 0) return [];

  // compute scores
  const scored = rows.map((r) => {
    const emb = JSON.parse(r.embedding);
    const score = cosineSim(qVec, emb);
    return { ...r, score };
  });

  // sort by embedding score desc
  scored.sort((a, b) => b.score - a.score);

  // If rerank requested, call reranker on top N
  if (rerank) {
    const topN = scored.slice(0, Math.max(k * 3, 12)); 
    try {
      const reranked = await reranker.rerankCandidates({
        query,
        candidates: topN,
        // you can pass additional options here
      });
      // reranked is array with {id, document_id, chunk_index, text, score}
      return reranked.slice(0, k).map((r) => ({
        id: r.id,
        document_id: r.document_id,
        chunk_index: r.chunk_index,
        text: r.text,
        score: r.score,
      }));
    } catch (e) {
      console.error("Reranker failed, falling back to embedding order:", e);
      return scored.slice(0, k).map((r) => ({
        id: r.id,
        document_id: r.document_id,
        chunk_index: r.chunk_index,
        text: r.text,
        score: r.score,
      }));
    }
  }

  return scored.slice(0, k).map((r) => ({
    id: r.id,
    document_id: r.document_id,
    chunk_index: r.chunk_index,
    text: r.text,
    score: r.score,
  }));
}

module.exports = {
  ingestDocument,
  retrieveTopK,
  generateEmbeddings,
  chunkText,
};
