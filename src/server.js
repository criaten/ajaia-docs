'use strict';

const path = require('node:path');
const { openDatabase } = require('./db');
const { seedIfEmpty } = require('./seed');
const { createApp, DEFAULT_DEMO_PASSWORD } = require('./app');

const port = Number(process.env.PORT || 3000);
const databaseFile = process.env.DATABASE_FILE || path.join(__dirname, '..', 'data', 'ajaia.db');

const db = openDatabase(databaseFile);
const seeded = seedIfEmpty(db);

const app = createApp({
  db,
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-insecure-session-secret',
  demoPassword: process.env.DEMO_PASSWORD || DEFAULT_DEMO_PASSWORD
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Ajaia Docs running at http://localhost:${port}`);
  console.log(`Database: ${databaseFile}${seeded ? ' (seeded demo data)' : ''}`);
  console.log(`Demo password for every seeded account: ${process.env.DEMO_PASSWORD || DEFAULT_DEMO_PASSWORD}`);
  console.log('Accounts: amaar@ajaia.dev (owner), sara@ajaia.dev, omar@ajaia.dev, layla@ajaia.dev');
});
