# LAUNCH: unset keys, IDs, links, email settings and legal details

Everything below is currently unset, placeholder, or operator-owned.
**No values are invented in this file** — each item says what to supply,
where it goes, and how to set it. Production deployment, payments and
secrets configuration require human approval (see `CLAUDE.md` and
`docs/LAUNCH_CHECKLIST.md`). For local development you can use the test
keys documented in `frontend/js/config.js` and `worker/test/` fixtures.

## 1. Cloudflare account and D1 database

| Item | Where it goes | Current state | How to set |
|---|---|---|---|
| Cloudflare API token | CI/local tooling only (`CLOUDFLARE_API_TOKEN`, see `.env.example`) | Unset | Create a scoped token in the Cloudflare dashboard, or `npx wrangler login`. Never commit it |
| Cloudflare account ID | CI/local tooling only (`CLOUDFLARE_ACCOUNT_ID`) | Unset | From the dashboard account page |
| D1 `database_id` | `worker/wrangler.toml` → `[[d1_databases]]` | Placeholder `00000000-…` | `npx wrangler d1 create tip-policy-kit-db`, paste the returned ID, then `npm run migrations:remote` (from `worker/`) |
| Staging database | `[env.staging]` in `wrangler.toml` has no D1 override | Staging would share the production binding config | Decide: create a separate staging D1 and add an `[env.staging]` `[[d1_databases]]` block, or accept shared config consciously |

## 2. Worker variables (`wrangler.toml` `[vars]`, non-secret)

| Variable | Where it goes | Current state | How to set |
|---|---|---|---|
| `PAGES_ORIGIN` | `[vars]` (and `[env.staging.vars]`) | `http://localhost:8788` | Set to the deployed frontend origin, no trailing slash. Used for password-reset links and reminder dashboard links |
| `ALLOWED_ORIGINS` | `[vars]` (and `[env.staging.vars]`) | `http://localhost:8788` | Set to the deployed frontend origin(s) allowed by CORS |
| `CONSULTATION_RETENTION_DAYS` | Optional Worker var/secret | Unset (default 1095 days) | Leave unset unless the operator chooses a different feedback retention period; the value is clamped to safe bounds in code |

## 3. Worker secrets (`wrangler secret put <NAME>` per environment)

| Secret | Where it goes | Current state | How to set |
|---|---|---|---|
| `STRIPE_WEBHOOK_SECRET` | Worker secret | Unset | Stripe Dashboard → Developers → Webhooks → your endpoint → Signing secret |
| `STRIPE_PAYMENT_LINK_URL` | Worker secret | Unset | The public Payment Link (see §5). Also powers `GET /api/payments/link` used by the checkout buttons |
| `TURNSTILE_SECRET_KEY` | Worker secret | Unset | Cloudflare Turnstile dashboard → widget → Secret key (see §6) |
| `CRON_SECRET` | Worker secret | Unset | Generate a random value (≥32 chars). Required for the manual cron endpoints; the scheduled trigger itself runs without it |
| `EMAIL_API_KEY` | Worker secret | Unset | Resend dashboard → API Keys (see §7) |
| `EMAIL_FROM` | Worker secret | Unset | A sender address on your verified domain, e.g. an address the operator supplies after domain verification |
| `DEV_LOG_RESET_TOKENS` | Local `.dev.vars` only | Unset | **Never set in production.** Locally set to `true` to print reset tokens to the dev console instead of emailing |

Listed in `wrangler.toml` comments / `.env.example` but **not read by any
code** (verified against `worker/src`): `STRIPE_SECRET_KEY`,
`SESSION_SECRET`. Do not set them unless code changes to use them.

## 4. Frontend public configuration (`frontend/js/config.js`, committed, no secrets)

| Key | Current state | How to set |
|---|---|---|
| `paymentLinkUrl` | `""` (landing buy button shows "Checkout coming soon") | Paste the same public Stripe Payment Link URL as `STRIPE_PAYMENT_LINK_URL` |
| `turnstileSiteKey` | `""` (staff form submits are unavailable) | Paste the Turnstile public site key for the deployed domain |
| `apiBaseUrl` | `""` (same-origin) | Leave empty if the frontend and Worker share an origin; otherwise set the Worker origin, e.g. `https://api.<domain>` |

## 5. Stripe

1. Create the Payment Link for the product at the advertised one-off price
   (£29 in current copy — operator confirms price and any tax settings).
2. Set its after-payment confirmation URL to `<frontend-origin>/success.html`
   and cancel URL to `<frontend-origin>/cancel.html` (both pages exist).
3. Register the webhook endpoint `https://<worker-domain>/api/payments/webhook`
   for events `checkout.session.completed` and
   `checkout.session.async_payment_succeeded`.
4. Copy the endpoint signing secret to `STRIPE_WEBHOOK_SECRET`.
5. Put the public Payment Link URL in both `STRIPE_PAYMENT_LINK_URL` (secret)
   and `frontend/js/config.js` (`paymentLinkUrl`).
6. Complete a test-mode purchase end to end: account provisioned, reset
   email arrives, sign-in works, workspace features unlock.

## 6. Cloudflare Turnstile

1. Create a widget for the deployed frontend domain (and `localhost`/127.0.0.1
   for local dev if wanted; test always-pass keys are documented in
   `frontend/js/config.js`).
2. Public site key → `frontend/js/config.js` (`turnstileSiteKey`).
3. Secret key → Worker secret `TURNSTILE_SECRET_KEY`.
4. Verify a staff-form submission passes, and that submissions fail closed
   with the secret removed.

## 7. Email (Resend)

1. Create a Resend account and verify the sending domain (SPF/DKIM DNS
   records at the domain registrar).
2. Set `EMAIL_API_KEY` and `EMAIL_FROM` as Worker secrets (§3).
3. Confirm delivery of: password-reset emails (new-buyer sign-in path) and
   three-year review reminders. Until this is done, provisioned buyers
   cannot sign in without operator help.

## 8. Deployment targets (choose one frontend platform)

| Piece | Setting | Current state |
|---|---|---|
| Frontend | Cloudflare Pages project `tip-policy-kit-frontend` serving `frontend/` (per `.env.example`), **or** Vercel (`vercel.json`: output directory `frontend`, clean URLs) | Both configs exist in the repo; pick one and set `PAGES_ORIGIN` / `ALLOWED_ORIGINS` / `apiBaseUrl` to match |
| Worker | `npm run deploy` from `worker/` (name `tip-policy-kit-api`), route or custom domain attached | `database_id` still placeholder (§1) |
| Cron | Trigger already declared in `wrangler.toml` (`0 9 * * *`) | Confirm enabled after deploy; watch the first scheduled run in Worker logs |
| Staging | `[env.staging]` Worker `tip-policy-kit-api-staging` | Update its `PAGES_ORIGIN`/`ALLOWED_ORIGINS` to the real staging origin |

## 9. Legal details still to supply (operator)

The privacy policy and terms currently name **no operator identity** —
they refer readers to "the contact details provided with your purchase
confirmation". Before selling, supply and publish:

- [ ] Legal entity name (sole trader or company) operating the service
- [ ] Durable contact email for privacy/data requests (and complaints)
- [ ] Postal address if the operator's legal advice requires one on the pages
- [ ] ICO registration/fee status (UK) and any appointed privacy lead/DPO
- [ ] Governing law and jurisdiction clause for the terms
- [ ] Confirmation that the Stripe purchase-confirmation contact route
      matches the published details
- [ ] Legal review of the privacy policy, terms, and 2027-requirements copy
      (see `CLAIMS.md` for the claim-by-claim source audit)

## 10. Post-launch checks

- [ ] `GET /api/health` returns `{"status":"ok"}` on the production Worker
- [ ] Test-mode purchase provisions an account and the reset email arrives
- [ ] Staff consultation form submits through Turnstile
- [ ] First scheduled cron run processes reminders/retention without errors
- [ ] Worker error rates and D1 usage reviewed after the first week
