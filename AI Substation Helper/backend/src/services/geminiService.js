// backend/src/services/geminiService.js

// Load .env immediately so process.env is populated
require("dotenv").config();

async function generateSubstationReply({ userMessage }) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY or GOOGLE_API_KEY is not set in environment variables (.env)."
    );
  }

  try {
    // Dynamically import the ESM SDK (keeps compatibility with your previous working code)
    const { GoogleGenerativeAI } = await import("@google/generative-ai");

    // Create client with API key
    const genAI = new GoogleGenerativeAI(apiKey);

    // Choose model — adjust if your project uses a different supported model
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    // Send the user prompt (plain string)
    const result = await model.generateContent(userMessage);

    // The SDK returns a response handle; extract text
    const response = await result.response;
    const text = response.text();

    return text;
  } catch (err) {
    // Provide a helpful error message while preserving original error
    const msg = err?.message || String(err);
    throw new Error("Gemini request failed: " + msg);
  }
}

module.exports = {
  generateSubstationReply,
};
