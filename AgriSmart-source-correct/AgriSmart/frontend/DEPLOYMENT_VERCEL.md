# Deploy web frontend to Vercel

The frontend uses `/backend/api` as a same-origin proxy. Next.js rewrites those requests to the Express API using `AGRISMART_BACKEND_URL`.

## Vercel project settings

- Set the frontend project's Root Directory to `frontend`.
- Set `AGRISMART_BACKEND_URL` to the HTTPS origin of the deployed backend, for example `https://agrismart-api.example.com` (do not include `/api`).
- Add the variable to both Preview and Production environments, then redeploy.
- Keep `NEXT_PUBLIC_API_URL=/backend/api` so browser requests continue through the rewrite.

The build now fails on Vercel if `AGRISMART_BACKEND_URL` is missing, uses HTTP, or points to localhost. Local development keeps the default `http://127.0.0.1:4000` target.
