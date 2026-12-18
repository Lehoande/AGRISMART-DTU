require('dotenv').config({ path: ['.env.local', '.env'] });
const pool = require('./db');
const { startBackgroundJobs } = require('./services/backgroundJobs');

let stopBackgroundJobs = () => {};
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Stopping AgriSmart background worker (${signal}).`);
  stopBackgroundJobs();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

async function start() {
  await pool.query('SELECT 1');
  if (shuttingDown) return;
  stopBackgroundJobs = startBackgroundJobs();
  console.log('AgriSmart background worker started.');
}

start().catch(async error => {
  console.error(`AgriSmart background worker could not connect to MySQL (${error?.code || error?.name || 'unknown'}).`);
  await pool.end().catch(() => {});
  process.exitCode = 1;
});
