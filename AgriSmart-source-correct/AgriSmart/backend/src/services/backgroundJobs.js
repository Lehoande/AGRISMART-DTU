const pool = require('../db');
const orderService = require('./orderService');
const { drainPushOutbox } = require('./pushWorker');
const { refreshGhnShipments } = require('./ghnTracking');
const { syncSepayRefundJobs } = require('./sepayRefundWorker');
const { remindComplaintDeadlines } = require('./complaintDeadlineReminders');
const { expireProductBatches } = require('./productBatchInventory');

const MAINTENANCE_LOCK = 'agrismart:scheduled-maintenance';
const jobs = [
  { name: 'push-outbox', intervalMs: 15_000, run: drainPushOutbox },
  { name: 'shipment-sync', intervalMs: 60_000, run: refreshGhnShipments },
  { name: 'sepay-refunds', intervalMs: 30_000, run: syncSepayRefundJobs },
  { name: 'payment-expiry', intervalMs: 10_000, run: () => orderService.expireUnpaidBankTransfers() },
  { name: 'complaint-deadlines', intervalMs: 30 * 60_000, run: () => remindComplaintDeadlines(pool) },
  { name: 'batch-expiry', intervalMs: 60_000, run: () => expireProductBatches(pool) },
];

const jobsByName = new Map(jobs.map(job => [job.name, job]));
const activeJobs = new Set();

function getBackgroundJobSchedules() {
  return jobs.map(({ name, intervalMs }) => ({ name, intervalMs }));
}

async function runBackgroundJob(name) {
  const job = jobsByName.get(name);
  if (!job) throw new Error('Unknown background job.');
  if (activeJobs.has(name)) return { status: 'skipped' };

  activeJobs.add(name);
  try {
    await job.run();
    return { status: 'completed' };
  } finally {
    activeJobs.delete(name);
  }
}

async function runMaintenanceJobs() {
  const lockConnection = await pool.getConnection();
  let locked = false;
  try {
    const [[lock]] = await lockConnection.query('SELECT GET_LOCK(?, 0) AS acquired', [MAINTENANCE_LOCK]);
    locked = Number(lock?.acquired) === 1;
    if (!locked) return { status: 'skipped', reason: 'already_running' };

    const results = {};
    for (const job of jobs) {
      try {
        results[job.name] = (await runBackgroundJob(job.name)).status;
      } catch (error) {
        results[job.name] = 'failed';
        console.error(`Background job ${job.name} failed (${error?.code || error?.name || 'unknown'}).`);
      }
    }
    return { status: Object.values(results).includes('failed') ? 'partial_failure' : 'completed', jobs: results };
  } finally {
    if (locked) {
      try {
        await lockConnection.query('SELECT RELEASE_LOCK(?)', [MAINTENANCE_LOCK]);
      } catch (error) {
        console.error(`Could not release background job lock (${error?.code || error?.name || 'unknown'}).`);
      }
    }
    lockConnection.release();
  }
}

function startBackgroundJobs() {
  const timers = jobs.map(({ name, intervalMs }) => {
    const tick = () => {
      void runBackgroundJob(name).catch(error => {
        console.error(`Background job ${name} failed (${error?.code || error?.name || 'unknown'}).`);
      });
    };
    tick();
    return setInterval(tick, intervalMs);
  });
  return () => timers.forEach(clearInterval);
}

module.exports = { getBackgroundJobSchedules, runBackgroundJob, runMaintenanceJobs, startBackgroundJobs };
