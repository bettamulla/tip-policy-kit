# Vailmoot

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

## Data lifecycle: retention and export

- **Retention:** the scheduled job deletes consultation feedback older than
  three years (1095 days), configurable with `CONSULTATION_RETENTION_DAYS`
  (clamped to 30..3650). It also removes expired sessions and password-reset
  tokens. Invoke manually with `POST /api/cron/maintenance` and the
  `CRON_SECRET`.
- **Export:** `GET /api/business/export` (authenticated) downloads the
  customer's records as JSON: account email, business profile, consultations,
  summaries, policies, payments and review reminders. Individual worker
  responses are deliberately excluded; they stay server-side and are deleted
  by the retention job.
- **Frontend:** the dashboard's business profile section has an
  **Export data** button.

## Security testing and launch preparation (M10)

- **Security audit suite**: `worker/test/security.test.ts` covers auth bypass
  (malformed/expired/over-cap tokens), IDOR across every business resource,
  SQL injection, stored-XSS handling, payload limits, consultation-URL
  penetration tests and CORS.
- **End-to-end journey**: `worker/test/e2e.test.ts` runs purchase webhook →
  password recovery → login → onboarding → consultation → staff submissions →
  summary publication → policy generation/finalisation → reminder email →
  review → PDF download against the real Worker and D1.
- **Mobile responsiveness**: static checks enforce viewport meta on every
  page, fluid capped container, 48px touch targets, no `100vw` layouts,
  reduced-motion and print styles. Real-device/browser testing is still
  required before launch.
- **Documents**: [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md) records
  verified controls, residual risks and recommendations;
  [`docs/LAUNCH_CHECKLIST.md`](docs/LAUNCH_CHECKLIST.md) lists code,
  infrastructure, Stripe, Turnstile, email, legal and monitoring steps, with
  human-approval items marked.

## Review tracking and reminders (M9)

- **Scheduling:** finalising a policy creates two `review_reminders` rows from
  its review date: an advance reminder 30 days before and a due reminder on
  the day. Dates always derive from the policy finalisation date, never the
  purchase date.
- **Delivery:** the Workers cron trigger (`0 9 * * *`) runs
  `processDueReminders`, which emails the business account address via Resend
  when `EMAIL_API_KEY` and `EMAIL_FROM` are configured. Unconfigured email
  leaves reminders scheduled (nothing is marked sent), provider errors mark
  them failed, and successful sends are marked sent so they never repeat.
- **Manual trigger:** `POST /api/cron/reminders` with
  `Authorization: Bearer $CRON_SECRET` (or `X-Cron-Secret`), compared in
  constant time.
- **Completed reviews:** `POST /api/policies/:id/review` on a finalised policy
  creates the next draft version with a review record appended, keeps the
  earlier version, and removes the superseded policy's unsent reminders.
  Finalising the new version sets its next review date and reminders.
- **Limitations:** reminders go to the account email; a reminder-settings UI
  is not implemented yet (would need an approved schema addition).

## Permanent dashboard (M8)

- `dashboard.html` consolidates the business profile, purchase status,
  consultation history, feedback summaries (draft or published), policy
  versions with PDF downloads, and the three-year review dates sorted by
  urgency (due/overdue wording computed from the policy's own review date).
- The dashboard is a read view with links to the management pages
  (`consultations.html`, `policies.html`, `summary.html`, `onboarding.html`);
  all data comes from the existing authenticated API with per-business scoping.
- Profiles provisioned from a payment show a prompt to complete onboarding
  until the placeholder business fields are replaced.
- Missing records (no payment, no summary) are shown as empty states, not
  errors; only 401 redirects to login and a missing profile redirects to
  onboarding.

## Policy generator (M7)

- **Templates** (`worker/src/lib/policy.ts`): proposed, revised and final
  policy drafts assembled from the business profile, tipping arrangements and,
  when linked, the consultation summary (agreement/concern areas, never raw
  responses). Every document states it is not legal advice and does not
  guarantee compliance.
- **Version history**: each generation inserts a new row, versioned per policy
  type, so nothing is overwritten. Finalised policies are immutable; create a
  new version instead.
- **Review date**: finalising records `next_review_date` as exactly three
  calendar years from the finalisation timestamp (never the purchase date),
  clamping 29 February.
- **Export** (`GET /api/policies/:id/download`): PDF by default, generated by a
  dependency-free ASCII PDF writer (`worker/src/lib/pdf.ts`, Helvetica,
  wrapped text, page breaks); `?format=md` returns markdown. DOCX is not
  supported.
- **Frontend**: `policies.html` generates drafts, edits them, finalises and
  downloads documents.

## Anonymised summary engine (M6)

- **Generation** (`POST /api/consultations/:id/summary/generate`, owner): a
  keyword-based theme extractor groups responses into seven tipping-policy
  themes and counts agreeing, disagreeing and neutral stances. No LLM is used.
- **Disclosure protection**: generation requires at least five responses, and
  a theme is reported only when at least five responses mention it
  (k-anonymity ≥ 5). Suppressed themes are counted, never named.
- **No fabrication, no quoting**: the summary is count-based and never quotes
  or paraphrases an individual response, so wording cannot re-identify a
  person. Raw feedback is read server-side only.
- **Employer review** (`GET/PUT /api/consultations/:id/summary`): the owner can
  edit the wording before publication. Published summaries are immutable.
- **Publication** (`POST .../summary/publish`): requires the consultation to
  be closed first; sets `published_at` and marks the consultation published.
  Anonymous visitors see the summary (and the text download at
  `.../summary/download`) only after publication; before that it returns 404.
- **Frontend**: `summary.html?id=<uuid>` serves both the employer review flow
  and the public read view (with print and download).

## Staff consultation engine (M5)

- **Employer API** (authenticated, scoped to the caller's business):
  `POST/GET /api/consultations`, `GET/PUT /api/consultations/:id`,
  `POST /api/consultations/:id/close`, `GET /api/consultations/:id/submissions`.
- **Public API**: `GET /api/consultations/:id/public` and
  `POST /api/consultations/:id/submissions`. The staff link is
  `/consult.html?id=<consultation UUID>`; UUID v4 is the unguessable capability.
- **Turnstile**: the public form requires Cloudflare Turnstile. Set the public
  site key in `frontend/js/config.js` and the secret with
  `wrangler secret put TURNSTILE_SECRET_KEY`. Verification fails closed when
  the secret is missing. For local development use Cloudflare's always-pass
  test keys (site `1x00000000000000000000AA`, secret
  `1x0000000000000000000000000000000AA`).
- **Duplicate prevention**: the browser generates a random per-consultation
  token, stored locally; the server keeps only a SHA-256 hash of
  `token | consultation` and guards the insert in a single SQL statement.
  The same browser cannot submit twice to one consultation, while different
  staff sharing one Wi-Fi each submit normally.
- **Rate limiting**: 60 submission attempts per hour per consultation and IP,
  counted only after Turnstile passes (best-effort, in-memory, per isolate).
- **Privacy**: the employer submissions endpoint returns only aggregates
  (total and the k≥5 disclosure threshold; no timestamps). Raw individual
  feedback is never returned; themes and summaries arrive with the M6 summary
  engine.
- **Frontend**: `consultations.html` manages consultations and shares staff
  links; `consult.html` is the mobile-friendly staff form.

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
