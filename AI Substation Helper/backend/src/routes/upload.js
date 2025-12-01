const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { randomUUID } = require("crypto");

const router = express.Router();

// Make sure uploads directory exists: backend/uploads
const uploadDir = path.join(__dirname, "..", "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
console.log("✅ Upload directory:", uploadDir);

// Configure Multer storage
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    const id = randomUUID();
    cb(null, `${id}${ext}`);
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      return cb(new Error("Only image uploads are allowed"));
    }
    cb(null, true);
  },
});

// POST /api/upload
// expects form-data with key "file"
router.post("/", upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  const attachmentId = randomUUID();
  const filePath = `/uploads/${req.file.filename}`;

  console.log("📸 Uploaded file:", {
    attachmentId,
    filePath,
    originalName: req.file.originalname,
  });

  return res.json({
    attachmentId,
    filePath,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
  });
});

module.exports = router;
