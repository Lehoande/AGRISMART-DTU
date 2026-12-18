# Background jobs

The API does not start recurring timers in production. Keep scheduled work in a separate process or invoke the protected maintenance endpoint.

## Separate worker process

The repository includes `backend/Dockerfile.worker` for a persistent container host (for example, a managed background-worker service). Build with `backend` as the build context and select `Dockerfile.worker`; the image contains only production dependencies and `src`, never `.env`, uploads, or local storage. Set production secrets through the host's environment/secret manager, not during image build.

Configure one worker instance only. The timer loop is intentionally hosted outside Vercel Functions; running multiple persistent worker replicas would execute some scheduled jobs more than once. The worker performs a MySQL connection check before starting timers and exits nonzero if it cannot connect, allowing the host to report/restart a failed deployment.

Set the worker's environment to the same production database and integrations as the API, including `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL=1`, `JWT_SECRET`, the same `AGRISMART_DOCUMENT_ENCRYPTION_KEY` used by the API, S3 storage settings, and any provider credentials required by enabled jobs. The document encryption secret must match the value used when seller documents were encrypted; if it was unset during migration, encryption used that migration environment's `JWT_SECRET`. Do not set `VERCEL=1` on the persistent worker. Set `BACKGROUND_JOBS_MODE=external` on the API service so only the worker owns the timers.

For local/container smoke use, build from the backend directory:

```sh
docker build -f Dockerfile.worker -t agrismart-worker .
```

Then configure the container's environment with the same database/provider settings before starting it. For local development, run these in two separate terminals/process definitions:

```powershell
# Terminal 1
npm start
# Terminal 2
npm run worker
```

For local development, `npm run dev` retains inline timers by default. Set `BACKGROUND_JOBS_MODE=external` if you also run `npm run worker` locally to avoid duplicate schedulers. A production server that should run timers in the API process must explicitly set `BACKGROUND_JOBS_MODE=inline`.

The standalone worker preserves the current task cadence: payment expiry every 10 seconds, push delivery every 15 seconds, SePay refund reconciliation every 30 seconds, shipment and batch refresh every minute, and complaint deadline reminders every 30 minutes.

## Vercel scheduled invocation

Set a random `CRON_SECRET` of at least 32 characters in the backend project's Production environment. A scheduler can call `GET https://<backend-domain>/api/internal/jobs/maintenance` with `Authorization: Bearer <CRON_SECRET>`. The endpoint fails closed when the secret is missing, and a MySQL advisory lock prevents overlapping maintenance runs.

For a Vercel Pro backend project, add this to `backend/vercel.json` (or the Vercel project root if it is configured elsewhere):

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "crons": [
    {
      "path": "/api/internal/jobs/maintenance",
      "schedule": "* * * * *"
    }
  ]
}
```

Vercel Cron is the legacy scheduler and remains supported; Vercel Schedules is its successor. Keep the same protected route if you switch schedulers.

Vercel Hobby scheduling is not frequent enough for payment expiry and notification delivery. A one-minute Vercel schedule also does not preserve the 10–30 second task cadence, so use `npm run worker` on a persistent worker service for production. Do not run the worker and the maintenance schedule at the same time: the MySQL advisory lock only prevents overlapping calls to the maintenance endpoint; it does not coordinate that endpoint with the worker's timer loop.
