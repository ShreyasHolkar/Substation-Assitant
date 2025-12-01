// backend/src/routes/chat.js
const express = require("express");
const { randomUUID } = require("crypto");
const db = require("../db/sqlite");
const { generateSubstationReply } = require("../services/geminiService");
const {
  classifyAndStoreForAttachments,
  buildLabelsSummary,
} = require("../services/classifierService");

const router = express.Router();

// Create a conversation if id not provided
function ensureConversation(conversationId) {
  if (conversationId) return conversationId;

  const newId = randomUUID();
  const insertConv = db.prepare(`
    INSERT INTO conversations (id, title)
    VALUES (?, ?)
  `);
  insertConv.run(newId, "New Substation Session");
  return newId;
}

// Light prompt builder (no hard constraints, allows Gemini to answer freely)
function buildLightPrompt(userQuestion, detectedLabels) {
  const labelsText = detectedLabels && detectedLabels.length
    ? `Detected equipment (from image): ${detectedLabels.join(", ")}.\n\n`
    : "";

  return (
    labelsText +
    "User question:\n" +
    userQuestion +
    "\n\n" +
    "Please answer the question in a concise and helpful manner. Use the detected equipment labels as context when relevant."
  );
}

// POST /api/chat
router.post("/", async (req, res) => {
  try {
    const {
      conversationId: incomingConvId,
      message,
      attachmentMetas = [],
    } = req.body;

    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "message (string) is required" });
    }

    const conversationId = ensureConversation(incomingConvId);

    // Insert user message
    const userMessageId = randomUUID();
    const insertMsg = db.prepare(`
      INSERT INTO messages (id, conversation_id, role, content)
      VALUES (?, ?, ?, ?)
    `);
    insertMsg.run(userMessageId, conversationId, "user", message);

    // bump updated_at
    db.prepare(
      `UPDATE conversations
       SET updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(conversationId);

    // Insert attachments linked to user message (if any)
    if (Array.isArray(attachmentMetas) && attachmentMetas.length > 0) {
      const insertAttachment = db.prepare(`
        INSERT INTO attachments (id, message_id, file_path, file_type, original_name)
        VALUES (?, ?, ?, ?, ?)
      `);

      attachmentMetas.forEach((att) => {
        insertAttachment.run(
          att.attachmentId,
          userMessageId,
          att.filePath,
          "image",
          att.originalName || null
        );
      });
    }

    // Classify attachments (if any) and build labels summary (non-blocking if classifier fails)
    let labelsSummary = "";
    let allLabels = [];
    if (attachmentMetas.length > 0) {
      try {
        allLabels = await classifyAndStoreForAttachments(attachmentMetas);
        labelsSummary = buildLabelsSummary(allLabels);
        if (labelsSummary) {
          console.log("Equipment labels summary:", labelsSummary);
        }
      } catch (clfErr) {
        console.error("Error running classifier:", clfErr);
        allLabels = [];
      }
    }

    const detectedLabels = [];
    try {
      // extract label strings from classifier output if present
      if (Array.isArray(allLabels) && allLabels.length > 0) {
        allLabels.forEach((entry) => {
          if (entry && Array.isArray(entry.labels)) {
            entry.labels.forEach((l) => {
              if (l && l.label && !detectedLabels.includes(l.label)) {
                detectedLabels.push(l.label);
              }
            });
          }
        });
      }
    } catch (e) {
      console.error("Error extracting labels:", e);
    }

    // Build a light prompt and call Gemini (single call)
    const prompt = buildLightPrompt(message, detectedLabels);

    let assistantText;
    try {
      assistantText = await generateSubstationReply({
        userMessage: prompt,
      });
    } catch (aiErr) {
      console.error("Error calling Gemini:", aiErr);
      assistantText =
        "I'm having trouble contacting the AI model right now. Please try again in a moment.";
    }

    // Store assistant message
    const assistantMessageId = randomUUID();
    insertMsg.run(assistantMessageId, conversationId, "assistant", assistantText);

    return res.json({
      conversationId,
      messages: [
        {
          id: userMessageId,
          role: "user",
          content: message,
          attachments: attachmentMetas,
        },
        {
          id: assistantMessageId,
          role: "assistant",
          content: assistantText,
          attachments: [],
        },
      ],
    });
  } catch (err) {
    console.error("Error in /api/chat:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
