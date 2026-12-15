const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const app = require('./src/app');
const { createServer } = require("http");
const { Server } = require("socket.io");
const generateResponse = require("./src/services/ai.service");

const PORT = process.env.PORT || 3001;
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

io.on("connection", (socket) => {
  console.log("A user connected:", socket.id);
  const chatHistory = [];

  socket.on("disconnect", () => {
    console.log("A user disconnected:", socket.id);
  });

  socket.on("clear-chat", () => {
    chatHistory.length = 0;
  });

  // AI message event
  socket.on('ai-message', async (data) => {
    const message = typeof data === "string" ? data.trim() : "";
    if (!message) {
      socket.emit("ai-message-response", "Please enter a non-empty message.");
      return;
    }

    console.log("AI message received:", message);

    chatHistory.push({
      role: "user",
      parts: [{ text: message }]
    });

    try {
      const response = await generateResponse(chatHistory);
      console.log("Gemini response:", response);

      chatHistory.push({
        role: "model",
        parts: [{ text: response }]
      });

      socket.emit("ai-message-response", response);
    } catch (err) {
      console.error("Error in generateResponse:", err);
      chatHistory.pop();
      socket.emit("ai-message-response", "Sorry, something went wrong!");
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});