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

## Frontend configuration (M3)

The static Pages site in `frontend/` includes the landing page, privacy policy,
terms and disclaimers, login/account recovery, business onboarding and a basic
dashboard shell. It is deployed with `wrangler pages deploy frontend`.

- `frontend/js/config.js` holds **public, human-controlled** configuration:
  set `paymentLinkUrl` to the public Stripe Payment Link URL once created
  (Milestone 4), and `apiBaseUrl` if the Worker is hosted on a different origin.
  No secrets belong in this file.
- `frontend/_headers` sets strict CSP and security headers. If `apiBaseUrl`
  points to a custom domain rather than `*.workers.dev`, update `connect-src`
  in `_headers` accordingly.
- Registration is available from `login.html`; Milestone 4 will gate account
  creation on verified Stripe payment confirmation.

## Payments and customer access (M4)

- **Checkout:** the public Stripe Payment Link URL is configured in
  `frontend/js/config.js` (public) and `STRIPE_PAYMENT_LINK_URL` for reference.
  No secret key is ever exposed to the browser.
- **Webhook:** `POST /api/payments/webhook` verifies the `Stripe-Signature`
  header (HMAC-SHA256 over `<timestamp>.<raw body>`, 5-minute tolerance,
  constant-time comparison) using `STRIPE_WEBHOOK_SECRET`. Configure the
  endpoint in Stripe to subscribe to `checkout.session.completed` and
  `checkout.session.async_payment_succeeded`.
- **Provisioning:** on a verified, paid checkout session the Worker creates the
  customer user (from the Stripe email), a placeholder business record and a
  `confirmed` payment row. Duplicate deliveries are idempotent by
  `stripe_session_id`; unverified or unpaid sessions never grant access.
  Placeholder business fields are replaced during onboarding.
- **Access:** the provisioned account has no usable password. Customers set
  one through account recovery on the login page; delivery of that email
  requires the transactional email provider configuration (human-controlled).
- **Status:** `GET /api/payments/status` (authenticated) returns the latest
  payment status for the caller's business. `GET /api/payments/link` returns
  the public Payment Link URL (503 until configured); it never exposes keys.
- **Redirects:** set the Payment Link's confirmation and cancellation URLs in
  the Stripe dashboard to `/success.html` and `/cancel.html`. The success page
  explains how to set a password; provisioning still happens only via the
  verified webhook, never from the browser redirect.
- **Secrets:** set `STRIPE_WEBHOOK_SECRET` with
  `wrangler secret put STRIPE_WEBHOOK_SECRET`. Never commit it.

## Authentication, password and rate-limit policy (M2)

- **Password hashing:** PBKDF2-HMAC-SHA256, 600,000 iterations (OWASP 2023
  minimum), 16-byte random salt, 32-byte key, via Cloudflare-native Web Crypto.
  Neither bcrypt nor argon2 is available in Workers Web Crypto; this
  Cloudflare-native KDF is documented for Claude architecture review.
  Measured local hash time in workerd: ~310 ms.
- **Password policy:** 10–1024 characters; email normalised to lowercase and
  validated. Registration returns 409 for duplicate emails.
- **Sessions:** opaque random 256-bit token returned to the client; only its
  SHA-256 hash is stored in `sessions`. Fixed 7-day expiry from creation and
  30-day absolute cap. Sliding 7-day idle expiry is not implemented in M2.
- **Password reset:** single-use random 256-bit token stored as SHA-256 hash,
  1-hour expiry, consumed atomically; success invalidates all user sessions.
  `POST /api/auth/forgot-password` always returns 202 to prevent enumeration.
  Email delivery is out of scope for M2; setting `DEV_LOG_RESET_TOKENS=true`
  in local `.dev.vars` prints the token for manual testing only — never set
  this in production.
- **Rate limiting (best-effort M2):** login limited to 5 attempts per 15
  minutes per IP (`CF-Connecting-IP`), held in per-isolate memory. A shared
  D1/KV-backed limiter is required before production scale. Consultation
  submission rate limiting (3/hour per IP + Turnstile) arrives in Milestone 5.
- **Authorisation:** every business query is scoped to the authenticated
  user's `user_id`; all inputs validated server-side with a 16 KB body limit
  and parameterised D1 queries.
- **Schema addition:** `0002_password_reset_tokens.sql` adds the
  `password_reset_tokens` table and index required by the Task 02 reset-token
  deliverable (not present in the initial schema).

## Deployment

Production deployment requires human approval. CI runs typecheck and tests on
push/PR; deployment is gated on `main` and configured secrets.
