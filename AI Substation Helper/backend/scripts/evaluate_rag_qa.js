// backend/scripts/evaluate_rag_qa.js
// Usage: node backend/scripts/evaluate_rag_qa.js backend/tests/rag_tests.json
// This script will call your chat endpoint (/api/chat) for each test question (no attachments),
// capture assistant text, and compute EM and token-F1 against expected_answer.

const fs = require("fs");
const path = require("path");
const axios = require("axios");

function tokenize(s) {
  if (!s) return [];
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D]/g, "'") // normalize quotes
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function f1Score(pred, gold) {
  const pTokens = tokenize(pred);
  const gTokens = tokenize(gold);
  if (pTokens.length === 0 && gTokens.length === 0) return { f1: 1, precision: 1, recall: 1 };
  if (pTokens.length === 0 || gTokens.length === 0) return { f1: 0, precision: 0, recall: 0 };
  const common = {};
  pTokens.forEach((t) => (common[t] = (common[t] || 0) + 1));
  let match = 0;
  const goldCount = {};
  gTokens.forEach((t) => (goldCount[t] = (goldCount[t] || 0) + 1));
  for (const t of Object.keys(common)) {
    match += Math.min(common[t], goldCount[t] || 0);
  }
  const precision = match / pTokens.length;
  const recall = match / gTokens.length;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { f1, precision, recall };
}

function exactMatch(pred, gold) {
  return tokenize(pred).join(" ") === tokenize(gold).join(" ");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.error("Usage: node evaluate_rag_qa.js <tests-json-path>");
    process.exit(1);
  }
  const testsPath = args[0];
  const raw = fs.readFileSync(testsPath, "utf8");
  const tests = JSON.parse(raw);

  const apiUrl = "http://localhost:5000/api/chat";
  const results = [];

  for (const t of tests) {
    console.log("Query:", t.id, "-", t.question);
    let assistantText = "";
    try {
      const resp = await axios.post(apiUrl, {
        conversationId: null,
        message: t.question,
        attachmentMetas: [],
      }, { timeout: 120000 });
      // backend returns messages array: [user, assistant]
      const data = resp.data;
      const assistantMsg = (data.messages || []).find((m) => m.role === "assistant");
      assistantText = assistantMsg ? assistantMsg.content : "";
    } catch (err) {
      console.error("API error for", t.id, err.message || err);
      assistantText = "";
    }

    const em = exactMatch(assistantText, t.expected_answer) ? 1 : 0;
    const { f1, precision, recall } = f1Score(assistantText, t.expected_answer);

    results.push({
      id: t.id,
      question: t.question,
      expected: t.expected_answer,
      predicted: assistantText,
      em,
      f1,
      precision,
      recall,
    });

    console.log(` -> EM=${em}  F1=${f1.toFixed(3)}  P=${precision.toFixed(3)} R=${recall.toFixed(3)}\n`);
  }

  // aggregate
  const total = results.length;
  const emSum = results.reduce((s, r) => s + r.em, 0);
  const f1Mean = results.reduce((s, r) => s + r.f1, 0) / total;
  const pMean = results.reduce((s, r) => s + r.precision, 0) / total;
  const rMean = results.reduce((s, r) => s + r.recall, 0) / total;

  console.log("=== AGGREGATE ===");
  console.log(`Total: ${total}`);
  console.log(`Exact Match (EM): ${(emSum / total * 100).toFixed(2)}%`);
  console.log(`Mean F1: ${(f1Mean * 100).toFixed(2)}%`);
  console.log(`Precision: ${(pMean * 100).toFixed(2)}%`);
  console.log(`Recall: ${(rMean * 100).toFixed(2)}%`);

  // write detailed results to file
  fs.writeFileSync("backend/tests/rag_eval_results.json", JSON.stringify(results, null, 2));
  console.log("Detailed per-query results written to backend/tests/rag_eval_results.json");
}

main().catch((e) => {
  console.error("fatal:", e);
  process.exit(1);
});
