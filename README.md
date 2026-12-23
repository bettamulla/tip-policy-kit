# Tip-Policy Kit

Tipping-policy consultation and documentation for UK hospitality and service businesses.
£29 one-off purchase. Self-service SaaS. Not legal advice.

## Repository layout

| Path | Purpose |
|------|---------|
| `frontend/` | Cloudflare Pages static site |
| `worker/src/` | Cloudflare Worker API (TypeScript) |
| `worker/migrations/` | D1 SQL migrations |
| `worker/test/` | Vitest + `@cloudflare/vitest-plugin` tests |
| `docs/specs/` | Approved architecture, schema, API and security specs |
| `docs/tasks/` | Milestone implementation tasks |

## Prerequisites

- Node.js 20+ and npm
- Cloudflare account with Wrangler authenticated (`npx wrangler login`)
- Cloudflare API token and account ID for CI deployment (human-controlled)

## Local setup

```bash
npm install
cp .env.example .env
```

Provision the D1 database once (human-controlled), then set `database_id` in
`worker/wrangler.toml`:

```bash
npx wrangler d1 create tip-policy-kit-db
```

Apply migrations locally and start the Worker:

```bash
npm run migrations:local
npm run dev
```

Check the health endpoint: `GET http://localhost:8787/api/health` → `{"status":"ok"}`.

Serve the frontend locally with any static server, e.g.:

```bash
npx serve frontend
```

## Environment variables

See `.env.example`. Secrets must be set via `wrangler secret put <NAME>` and
GitHub Actions secrets — never committed to git.

## Verification

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

## Deployment

Production deployment requires human approval. CI runs typecheck and tests on
push/PR; deployment is gated on `main` and configured secrets.
