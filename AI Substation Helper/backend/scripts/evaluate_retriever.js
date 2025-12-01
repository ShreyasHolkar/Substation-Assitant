// backend/scripts/evaluate_retriever.js
// Usage: node backend/scripts/evaluate_retriever.js backend/tests/rag_tests.json
const fs = require("fs");
const path = require("path");

// require the embeddingsService used by your backend
const embeddingsService = require("../src/services/embeddingsService");

function usageAndExit() {
  console.error("Usage: node evaluate_retriever.js <tests-json-path> [k1,k2,...]");
  process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) usageAndExit();
  const testsPath = args[0];
  const ks = (args[1] || "1,3,5").split(",").map((x) => parseInt(x, 10));

  const raw = fs.readFileSync(testsPath, "utf8");
  const tests = JSON.parse(raw);
  console.log(`Loaded ${tests.length} tests. Evaluating recall@${ks.join(",")}, MRR.`);

  const metrics = {
    total: tests.length,
    recallAt: Object.fromEntries(ks.map((k) => [k, 0])),
    mrrSum: 0,
    meanRankSum: 0,
    missingCount: 0,
  };

  for (const t of tests) {
    const q = t.question;
    const expectedDocs = (t.expected_document_ids || []).map(String);

    // call retriever
    let retrieved = [];
    try {
      retrieved = await embeddingsService.retrieveTopK({ query: q, k: Math.max(...ks) });
    } catch (err) {
      console.error("Retriever error:", err);
      continue;
    }

    // list doc ids in order
    const docIds = retrieved.map((r) => String(r.document_id));

    // compute recall@k for each k
    ks.forEach((k) => {
      const topK = docIds.slice(0, k);
      const hit = expectedDocs.some((d) => topK.includes(d));
      if (hit) metrics.recallAt[k] += 1;
    });

    // compute MRR / rank
    let rank = -1;
    for (let i = 0; i < docIds.length; i++) {
      if (expectedDocs.includes(docIds[i])) {
        rank = i + 1;
        break;
      }
    }
    if (rank === -1) {
      metrics.mrrSum += 0;
      metrics.meanRankSum += docIds.length + 1;
      metrics.missingCount += 1;
    } else {
      metrics.mrrSum += 1 / rank;
      metrics.meanRankSum += rank;
    }
  }

  console.log("\nRESULTS:");
  console.log(`Total queries: ${metrics.total}`);
  ks.forEach((k) => {
    console.log(`recall@${k}: ${(metrics.recallAt[k] / metrics.total * 100).toFixed(2)}%`);
  });
  console.log(`MRR: ${(metrics.mrrSum / metrics.total).toFixed(4)}`);
  console.log(`Mean Rank (lower better): ${(metrics.meanRankSum / metrics.total).toFixed(2)}`);
  console.log(`Missing (no relevant in top ${Math.max(...ks)}): ${metrics.missingCount}`);
}

main().catch((e) => {
  console.error("fatal:", e);
  process.exit(1);
});
