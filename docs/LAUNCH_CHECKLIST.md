# Launch Checklist

Production deployment and all payments/secrets configuration require human
approval. Items marked **[human]** cannot be completed by the coding agent.

## Code verification (before tagging a release)

- [ ] `npm run typecheck` passes
- [ ] `npm run lint` passes
- [ ] `npm test` passes (Worker suites + frontend suite)
- [ ] `npm run build` passes
- [ ] Hallmark gate clean: `node <hallmark>/scripts/sloplint.mjs frontend --genre modern-minimal`
- [ ] `npx wrangler d1 migrations apply tip-policy-kit-db --local` applies all migrations
- [ ] `wrangler dev` starts; `GET /api/health` returns `{"status":"ok"}`
- [ ] No secrets committed (`.env`, `.dev.vars`, keys, tokens)
- [ ] `worker/wrangler.toml` `database_id` is the real D1 ID (not the placeholder)

## Cloudflare infrastructure **[human]**

- [ ] Create the D1 database (`wrangler d1 create tip-policy-kit-db`) and set `database_id`
- [ ] Apply migrations to the remote database (`--remote`)
- [ ] Create the Pages project and deploy `frontend/`
- [ ] Create the Worker and set its route/custom domain
- [ ] Set Worker secrets with `wrangler secret put`:
      `STRIPE_WEBHOOK_SECRET`, `TURNSTILE_SECRET_KEY`, `CRON_SECRET`,
      `EMAIL_API_KEY`, `EMAIL_FROM`
- [ ] Set non-secret vars in `wrangler.toml`: `PAGES_ORIGIN`, `ALLOWED_ORIGINS`
- [ ] Confirm the cron trigger is enabled (`0 9 * * *`)
- [ ] Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to GitHub Actions secrets

## Stripe **[human]**

- [ ] Create the £29 Payment Link
- [ ] Set its confirmation URL to `/success.html` and cancel URL to `/cancel.html`
- [ ] Register the webhook endpoint `https://<worker-domain>/api/payments/webhook`
      for `checkout.session.completed` and `checkout.session.async_payment_succeeded`
- [ ] Copy the webhook signing secret to `STRIPE_WEBHOOK_SECRET`
- [ ] Put the public Payment Link in `frontend/js/config.js` (`paymentLinkUrl`)
- [ ] Complete a test-mode purchase end to end and confirm the account is provisioned

## Turnstile **[human]**

- [ ] Create the Turnstile widget for the Pages domain
- [ ] Put the public site key in `frontend/js/config.js` (`turnstileSiteKey`)
- [ ] Set the secret key as `TURNSTILE_SECRET_KEY`
- [ ] Confirm the staff consultation form submits with the widget

## Email **[human]**

- [ ] Create a Resend account and verify the sending domain
- [ ] Set `EMAIL_API_KEY` and `EMAIL_FROM`
- [ ] Confirm password-recovery and review-reminder emails arrive

## Product and legal **[human]**

- [ ] Fill in operator contact details on the privacy policy and terms pages
- [ ] Have the privacy policy, terms and 2027-requirements copy reviewed
- [ ] Decide the open self-registration vs payment-gated registration question
- [ ] Agree data retention (feedback 3 years) and a deletion/export process
- [ ] Confirm the business details required on consultation pages

## Post-launch monitoring **[human]**

- [ ] Watch Worker error rates and D1 usage for the first week
- [ ] Confirm reminders fire and email delivery succeeds
- [ ] Keep D1 backups/exports and review the security audit's residual risks
