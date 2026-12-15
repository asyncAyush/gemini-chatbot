const { GoogleGenAI } = require("@google/genai");

const ai = new GoogleGenAI({});
const MODELS = [
  process.env.GEMINI_MODEL,
  "gemini-3-flash-preview",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
].filter(Boolean);

async function generateResponse(chatHistory) {
  let lastError;
  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: chatHistory,
        config: {
          httpOptions: { timeout: 30000 },
        },
      });
      return response.text;
    } catch (err) {
      lastError = err;
      const status = err?.status;
      // Retry with the next model only on model availability, quota, or transient overload/timeout errors
      if (status === 404 || status === 429 || status === 503 || status === 504) {
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

module.exports = generateResponse;