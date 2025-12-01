const express = require("express");
const db = require("../db/sqlite");

const router = express.Router();

// GET /api/conversations
router.get("/", (req, res) => {
  try {
    const rows = db
      .prepare(`
        SELECT
          c.id,
          c.title,
          c.created_at,
          c.updated_at,
          (
            SELECT content
            FROM messages m
            WHERE m.conversation_id = c.id
            ORDER BY m.created_at DESC
            LIMIT 1
          ) AS last_message
        FROM conversations c
        ORDER BY c.updated_at DESC
      `)
      .all();

    res.json({ conversations: rows });
  } catch (err) {
    console.error("Error in GET /api/conversations:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /api/conversations/:id
router.get("/:id", (req, res) => {
  try {
    const { id } = req.params;

    const conv = db
      .prepare(
        `SELECT id, title, created_at, updated_at
         FROM conversations
         WHERE id = ?`
      )
      .get(id);

    if (!conv) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const messages = db
      .prepare(
        `SELECT id, role, content, created_at
         FROM messages
         WHERE conversation_id = ?
         ORDER BY created_at ASC`
      )
      .all(id);

    // Attachments for those messages
    const messageIds = messages.map((m) => m.id);
    let attachmentsByMessage = {};
    if (messageIds.length > 0) {
      const placeholders = messageIds.map(() => "?").join(",");
      const rows = db
        .prepare(
          `SELECT id, message_id, file_path, file_type, original_name, created_at
           FROM attachments
           WHERE message_id IN (${placeholders})`
        )
        .all(...messageIds);

      attachmentsByMessage = rows.reduce((acc, att) => {
        acc[att.message_id] = acc[att.message_id] || [];
        acc[att.message_id].push(att);
        return acc;
      }, {});
    }

    const resultMessages = messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      attachments:
        attachmentsByMessage[m.id]?.map((att) => ({
          attachmentId: att.id,
          filePath: att.file_path,
          originalName: att.original_name,
          mimeType: att.file_type,
        })) ?? [],
    }));

    res.json({
      conversationId: conv.id,
      title: conv.title,
      messages: resultMessages,
    });
  } catch (err) {
    console.error("Error in GET /api/conversations/:id:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
