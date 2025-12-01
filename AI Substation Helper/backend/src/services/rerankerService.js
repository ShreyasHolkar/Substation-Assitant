/** backend/src/services/rerankerService.js
const { generateSubstationReply } = require("./geminiService");

/**
 * rerankCandidates({ query, candidates })
 * - candidates: array of rows { id, document_id, chunk_index, text, score }
 * Returns: same shape sorted by new LLM score desc (score field replaced by llm_score)
 *
 * Note: This calls the LLM once per candidate (expensive). Use only for small top-N.
 */
/**async function rerankCandidates({ query, candidates }) {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];

  const scored = [];
  // sequential (safer) - for parallel, use Promise.all with throttling
  for (const c of candidates) {
    const prompt = `
You are a relevance judge. Rate how relevant the following rule expert is to answering the user's question on a scale of 0 to 100 (100 means perfectly relevant). 
Respond with a single integer only, no commentary.

User question:
${query}

Rule excerpt:
${c.text}
`;
    try {
      const resp = await generateSubstationReply({ userMessage: prompt });
      // parse integer from resp
      const m = (resp || "").match(/\d{1,3}/);
      let score = 0;
      if (m) score = Math.min(100, Math.max(0, parseInt(m[0], 10)));
      // fallback: keep cosine score if parse fails
      scored.push({ ...c, score: score / 100.0 });
    } catch (e) {
      console.error("Reranker error for candidate:", c.id, e);
      scored.push({ ...c, score: c.score || 0 });
    }
  }

  // sort desc by LLM score
  scored.sort((a, b) => (b.score || 0) - (a.score || 0));
  return scored;
}

module.exports = {
  rerankCandidates,
};
*/