const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const localEnv = path.join(__dirname, '.env');
const sharedEnv = path.resolve(__dirname, '../../backend/.env');
if (fs.existsSync(localEnv)) {
  dotenv.config({ path: localEnv });
} else if (fs.existsSync(sharedEnv)) {
  dotenv.config({ path: sharedEnv });
} else {
  dotenv.config();
}

const app = require('./src/app');
const { createServer } = require('http');
const { Server } = require('socket.io');
const generateResponse = require('./src/services/ai.service');

const PORT = process.env.PORT || 3002;
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);
  const chatHistory = [];

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
  });

  socket.on('clear-chat', () => {
    chatHistory.length = 0;
  });

  socket.on('ai-message', async (data) => {
    const message = typeof data === 'string' ? data.trim() : '';
    if (!message) {
      socket.emit('ai-message-response', 'Please enter a non-empty message.');
      return;
    }

    chatHistory.push({
      role: 'user',
      parts: [{ text: message }],
    });

    try {
      const response = await generateResponse(chatHistory);
      chatHistory.push({
        role: 'model',
        parts: [{ text: response }],
      });
      socket.emit('ai-message-response', response);
    } catch (err) {
      console.error('Error in generateResponse:', err);
      chatHistory.pop();
      socket.emit('ai-message-response', 'Sorry, something went wrong. Please try again.');
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`Chatbot server is running on port ${PORT}`);
});
