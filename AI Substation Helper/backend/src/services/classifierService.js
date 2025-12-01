const path = require("path");
const { spawn } = require("child_process");
const db = require("../db/sqlite");

const MODEL_THRESHOLD = 0.65;

function runPythonClassifier(imagePath) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, "..", "..", "ml", "classify_substation.py");
    console.log("📌 Using classifier script:", scriptPath);
    const py = spawn("python", [scriptPath, imagePath]);

    let stdout = "";
    let stderr = "";

    py.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    py.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    py.on("close", (code) => {
      if (code !== 0) {
        return reject(
          new Error(
            `Python classifier exited with code ${code}. stderr: ${stderr}`
          )
        );
      }

      try {
        const parsed = JSON.parse(stdout);
        resolve(parsed);
      } catch (err) {
        reject(
          new Error(
            `Failed to parse classifier output: ${err.message}. Raw: ${stdout}`
          )
        );
      }
    });
  });
}

/**
 * Classify a single attachment.
 * attachmentMeta has shape: { attachmentId, filePath, originalName, mimeType }
 */
async function classifyAttachment(attachmentMeta) {
  // filePath from frontend is like "/uploads/uuid.jpg"
  // Convert to absolute path under backend folder
  const relativePath = attachmentMeta.filePath.replace(/^\//, ""); // "uploads/uuid.jpg"
  const absPath = path.join(__dirname, "..", relativePath);

  const result = await runPythonClassifier(absPath);

  const labels = Array.isArray(result.labels) ? result.labels : [];

  // Normalize shape to { label, confidence }
  return labels.map((l) => ({
    label: l.label,
    confidence: l.score,
  }));
}

/**
 * Classify each attachment and store results in equipment_labels.
 * Returns a summary structure for building prompts.
 */
async function classifyAndStoreForAttachments(attachmentMetas) {
  const insertLabel = db.prepare(`
    INSERT INTO equipment_labels (attachment_id, label, confidence)
    VALUES (?, ?, ?)
  `);

  const allLabels = [];

  for (const att of attachmentMetas) {
    try {
      const labels = await classifyAttachment(att);

      for (const lab of labels) {
        insertLabel.run(att.attachmentId, lab.label, lab.confidence);
      }

      allLabels.push({
        attachmentId: att.attachmentId,
        labels,
      });
    } catch (err) {
      console.error(
        `Error classifying attachment ${att.attachmentId}:`,
        err.message
      );
      // still push an empty entry so caller can handle gracefully
      allLabels.push({
        attachmentId: att.attachmentId,
        labels: [],
      });
    }
  }

  return allLabels;
}

/**
 * Turn labels into a human-readable summary for the prompt.
 */
function buildLabelsSummary(allLabels) {
  if (!allLabels || allLabels.length === 0) return "";

  const parts = allLabels.map((entry, index) => {
    if (!entry.labels || entry.labels.length === 0) {
      return `Image ${index + 1}: no clear equipment detected.`;
    }
    const list = entry.labels
      .map(
        (l) =>
          `${l.label} (${Math.round((l.confidence ?? 0) * 100)}%)`
      )
      .join(", ");
    return `Image ${index + 1}: ${list}.`;
  });

  return parts.join(" ");
}

module.exports = {
  classifyAndStoreForAttachments,
  buildLabelsSummary,
};
