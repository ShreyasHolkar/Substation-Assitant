// backend/scripts/generate_tests_from_docs.js
const fs = require("fs");
const path = require("path");
const db = require("../src/db/sqlite");

const outPath = path.join(__dirname, "..", "tests", "rag_tests_autogen.json");
if (!fs.existsSync(path.join(__dirname, "..", "tests"))) fs.mkdirSync(path.join(__dirname, "..", "tests"));

const keywords = [
  "inspect", "inspection", "maintain", "maintenance", "replace", "replacement",
  "interval", "must", "shall", "should", "do not", "do n't", "danger", "leakage"
];

function containsKeyword(s) {
  if (!s) return false;
  const t = s.toLowerCase();
  return keywords.some((k) => t.includes(k));
}

const rows = db.prepare("SELECT id, document_id, chunk_index, text FROM doc_chunks").all();

const tests = [];
let counter = 0;
for (const r of rows) {
  const sentences = r.text
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?])\s+/g)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const s of sentences) {
    if (containsKeyword(s) && s.length > 20 && s.length < 600) {
      counter += 1;
      tests.push({
        id: `auto-${counter}`,
        question: `According to the rules, what does the document say about: "${s.split(" ").slice(0,8).join(" ")}..."?`,
        expected_document_ids: [String(r.document_id)],
        expected_chunk_ids: [String(r.id)],
        expected_answer: s
      });
    }
  }
}

// write out a sample (limit to 200 tests)
fs.writeFileSync(outPath, JSON.stringify(tests.slice(0, 200), null, 2), "utf8");
console.log("Wrote", outPath, "with", Math.min(tests.length, 200), "tests (out of", tests.length, ")");
