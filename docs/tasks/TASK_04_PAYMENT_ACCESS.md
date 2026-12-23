# OpenCode Task 04 — Payment and Customer Access

## Objective
Implement Milestone 4: Stripe Payment Link checkout with verified webhook provisioning. A test payment creates a user + business; unverified payments do not. No secrets committed; all Stripe keys via Cloudflare env/secrets.

## Prerequisites
Read: docs/specs/MASTER_SPEC.md, docs/specs/DATABASE_SCHEMA.md, docs/specs/API_SPEC.md, docs/specs/SECURITY_MODEL.md

## Deliverables

### 1. Payment config (`worker/src/lib/payments.ts` or similar)
- Read Stripe keys from env: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PAYMENT_LINK_URL`.
- Helper to verify Stripe webhook signatures (HMAC-SHA256 over `t=...,v1=...` format; reject if timestamp older than 5 minutes; constant-time compare).
- Helper to construct/return the configured Payment Link URL for the frontend (no secret key needed client-side).

### 2. Payment routes (`worker/src/routes/payments.ts`)
- `POST /api/payments/webhook` — verify Stripe signature; parse event; on `checkout.session.completed`, create user (from customer email) + business stub + payment record; idempotent by `stripe_session_id`. Return 200 on success. Return 400 on invalid signature.
- `GET /api/payments/status` — auth required; return current user's latest payment status (or 404 if none).

### 3. Provisioning logic
- On payment success: create user with role `business_owner` (random password placeholder hashed, or password set later via reset flow), create business with minimal fields (name from metadata or placeholder), create payment row with status `confirmed`, stripe_session_id unique.
- Duplicate webhook delivery must not create duplicate users/businesses (idempotent by stripe_session_id).
- Unverified (bad signature) payments must not provision anything.

### 4. Frontend
- Landing page CTA links to Stripe Payment Link URL (from config or env-injected). Add `frontend/js/config.js` entry if needed.
- Success/cancel redirect pages (or query param handling) — at minimum, a `/success` style page or message telling user to check email / set password. Keep minimal; payment provisioning happens via webhook.

### 5. Tests (`worker/test/payments.test.ts`)
- Webhook with valid signature + checkout.session.completed → creates user + business + payment; returns 200.
- Duplicate webhook delivery (same session id) → no duplicate; returns 200.
- Webhook with invalid signature → 400; no records created.
- `GET /api/payments/status` returns status for authenticated user; 401 without token.

### 6. CI / docs
- `.env.example` already lists Stripe vars; ensure documented.
- README note: webhook endpoint must be registered in Stripe dashboard; secret via `wrangler secret put`.

## Acceptance Criteria
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] All tests pass (`npm test`).
- [ ] Webhook signature verification tested (valid + invalid).
- [ ] Idempotency tested.
- [ ] No secrets committed.

## Constraints
- Use TypeScript for Worker code.
- Minimal dependencies; verify signatures with Web Crypto (HMAC-SHA256).
- No secrets in repository.
- Do not implement email sending (Milestone 5+); password reset flow already exists for users to set password.

## Branch
Create branch: `task/04-payment-access`
Commit when complete with message: "feat: payment and customer access (M4)"