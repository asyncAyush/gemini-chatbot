const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const app = require('./src/app');
const { createServer } = require('http');
const { Server } = require('socket.io');
const generateResponse = require('./src/services/ai.service');
const { churnEngine } = require('./src/ml/engine');

const PORT = process.env.PORT || 3001;
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);
  const chatHistory = [];

  socket.on('disconnect', () => {
    console.log('A user disconnected:', socket.id);
  });

  socket.on('clear-chat', () => {
    chatHistory.length = 0;
  });

  // AI Decision-Support Copilot message event
  socket.on('ai-message', async (payload) => {
    const rawText = typeof payload === 'string' ? payload : payload?.message;
    const selectedCustomerId = typeof payload === 'object' ? payload?.customerId : undefined;
    const message = typeof rawText === 'string' ? rawText.trim() : '';

    if (!message) {
      socket.emit('ai-message-response', 'Please enter a non-empty question.');
      return;
    }

    console.log('Copilot message received:', message);

    chatHistory.push({
      role: 'user',
      parts: [{ text: message }],
    });

    try {
      const systemContext = churnEngine.getCopilotContext(selectedCustomerId);
      const response = await generateResponse(chatHistory, systemContext);

      chatHistory.push({
        role: 'model',
        parts: [{ text: response }],
      });

      socket.emit('ai-message-response', response);
    } catch (err) {
      console.error('Error in generateResponse:', err);
      chatHistory.pop();
      socket.emit('ai-message-response', 'Sorry, the AI Decision Copilot is temporarily unavailable.');
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
