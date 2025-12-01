const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const path = require("path");


dotenv.config();

const app = express();

// Middleware
app.use(cors()); // allow frontend at 5173 to talk to backend at 5000
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files from backend/uploads
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));

// Routes
const uploadRoutes = require("./routes/upload");
const chatRoutes = require("./routes/chat");
const conversationRoutes = require("./routes/conversations");
const documentRoutes = require("./routes/documents");
app.use("/api/documents", documentRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/chat", chatRoutes);

// Health check
app.get("/", (req, res) => {
  res.json({ status: "ok", message: "Substation chatbot backend is running" });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server listening on port ${PORT}`);
});
