const fs = require('fs');
const path = require('path');
const express = require('express');
const { churnEngine } = require('./ml/engine');

const app = express();
app.use(express.json());

// Allow Vite dev server in local development
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

const frontendDistPath = path.join(__dirname, '../../frontend/dist');
const frontendIndexPath = path.join(frontendDistPath, 'index.html');

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'intelliserve-churn-platform' });
});

app.get('/api/overview', (_req, res) => {
  res.json(churnEngine.getOverview());
});

app.get('/api/models', (_req, res) => {
  res.json(churnEngine.getModelsReport());
});

app.get('/api/customers', (req, res) => {
  res.json(churnEngine.getCustomers(req.query));
});

app.post('/api/predict', (req, res) => {
  const result = churnEngine.scoreCustomer(req.body);
  res.json(result);
});

app.post('/api/retrain', (req, res) => {
  churnEngine.runExperiment(req.body || {});
  res.json({
    overview: churnEngine.getOverview(),
    models: churnEngine.getModelsReport(),
    governance: churnEngine.getGovernance('normal'),
  });
});

app.get('/api/governance', (req, res) => {
  res.json(churnEngine.getGovernance(req.query.scenario));
});

app.get('/api/workbook', (_req, res) => {
  res.json(churnEngine.getWorkbookSummary());
});

if (fs.existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath));
}

app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/socket.io') || req.path.startsWith('/api')) {
    return next();
  }
  if (fs.existsSync(frontendIndexPath)) {
    return res.sendFile(frontendIndexPath);
  }
  return res.json({ status: 'ok', service: 'intelliserve-churn-platform' });
});

module.exports = app;
