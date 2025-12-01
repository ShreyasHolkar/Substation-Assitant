// backend/src/routes/documents.js
const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { randomUUID } = require("crypto");
const { ingestDocument } = require("../services/embeddingsService");
const pdfParse = require("pdf-parse");

const router = express.Router();

const uploadDir = path.join(__dirname, "..", "uploads");
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const id = randomUUID();
    const ext = path.extname(file.originalname);
    cb(null, `${id}${ext}`);
  },
});
const upload = multer({ storage });

// POST /api/documents/upload  (multipart: file + optional fields: title, classes)
router.post("/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const savedPath = path.join(uploadDir, req.file.filename);
    const originalName = req.file.originalname;
    const ext = path.extname(originalName).toLowerCase();

    // Accept classes/tags as a CSV string (form field "classes" or "tags")
    const classesCsv = req.body.classes || req.body.tags || null;
    const tags = classesCsv ? classesCsv : null;

    let fullText = "";

    if (ext === ".pdf") {
      const data = fs.readFileSync(savedPath);
      const parsed = await pdfParse(data);
      fullText = parsed.text || "";
    } else if (ext === ".txt" || ext === ".md") {
      fullText = fs.readFileSync(savedPath, "utf8");
    } else if (ext === ".json") {
      // load JSON, pretty-print into text
      const jsonData = JSON.parse(fs.readFileSync(savedPath, "utf8"));
      fullText = JSON.stringify(jsonData, null, 2);
    } else {
      // unsupported type
      return res.status(400).json({ error: "Unsupported document type. Allowed: .txt, .md, .pdf, .json" });
    }

    const title = req.body.title || originalName;
    const source = `/uploads/${req.file.filename}`;

    const result = await ingestDocument({ title, source, fullText, tags });

    return res.json({ ok: true, documentId: result.documentId, chunkCount: result.chunkCount });
  } catch (err) {
    console.error("Error in /api/documents/upload:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
