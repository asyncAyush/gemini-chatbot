const fs = require('fs');
const path = require('path');
const express = require('express');

const app = express();
const frontendDistPath = path.join(__dirname, '../../frontend/dist');
const frontendIndexPath = path.join(frontendDistPath, 'index.html');

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'gemini-chatbot-only' });
});

if (fs.existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath));
}

app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/socket.io')) {
    return next();
  }
  if (fs.existsSync(frontendIndexPath)) {
    return res.sendFile(frontendIndexPath);
  }
  return res.json({ status: 'ok', service: 'gemini-chatbot-only' });
});

module.exports = app;
