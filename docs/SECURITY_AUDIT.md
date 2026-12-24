# Security Audit (Milestone 10)

Scope: the Vailmoot: fair tip consultations Worker API and static frontend in this repository.
Method: automated adversarial tests (`worker/test/security.test.ts`,
`worker/test/e2e.test.ts` plus the per-feature suites), static frontend checks
(`tests/frontend.test.mjs`) and manual review against the approved security
model. No external penetration test or browser-based scan was available in
this environment.

## Verified controls

| Area | Evidence |
|------|----------|
| Auth bypass | Missing, malformed, unknown, SQLi-shaped, expired and >30-day tokens are rejected with 401 (`security.test.ts`). Sessions are opaque 256-bit tokens stored only as SHA-256 hashes. |
| Session lifecycle | Logout revokes the session; password reset deletes all sessions for the user (`auth.test.ts`, `security.test.ts`). |
| IDOR | Every business-scoped resource (business, consultations, submissions aggregate, summaries, policies, downloads, reviews) returns 404 for another business (`security.test.ts`). Queries always filter by the authenticated business ID. |
| SQL injection | All D1 access is parameterised; injection-shaped emails, tokens, path IDs and stored text do not error or alter tables (`security.test.ts`). |
| Stored XSS | API responses are JSON with `application/json`; frontend renders user data through `textContent` or an `escapeHtml` helper; strict CSP (`frontend/_headers`) blocks inline scripts. |
| Payment forgery | Stripe signatures are HMAC-SHA256 verified with constant-time comparison and a 5-minute tolerance; unsigned, forged, tampered and stale requests create nothing (`payments.test.ts`). |
| Consultation URLs | Guessed/malformed UUIDs 404; public info exposes only consultation-facing fields; submissions require Turnstile (fails closed when unconfigured), are rate limited and de-duplicated; raw feedback is never returned (`security.test.ts`, `consultations.test.ts`). |
| Summary anonymity | k≥5 themes only, count-based text, no quotes or raw responses, suppression never names themes (`summary.test.ts`). |
| Payload limits | JSON bodies over 16 KB and webhook bodies over 64 KB are rejected (`security.test.ts`). |
| CORS | Only configured origins are reflected; credentials are never allowed (`foundation.test.ts`, `security.test.ts`). |
| Secrets | No secrets in the repository or client code; all keys via Cloudflare/GitHub secrets (`tests/frontend.test.mjs`). |
| Cron | `CRON_SECRET` compared on SHA-256 digests in constant time (`reminders.test.ts`). |

## Residual risks and recommendations

1. **Rate limiting is best-effort.** Buckets live in Worker isolate memory
   (login 5/15 min, submissions 3/hour, documented in the README). Before
   scale, move to a Durable Object or D1-backed limiter.
2. **Consultation URL is a UUID v4 capability.** The security model mentions a
   UUID plus a secret, but the approved schema has no token column. If a
   separate secret is required, approve a migration and rotate-able token.
3. **Password KDF is PBKDF2-SHA256 (600k iterations)**, justified because
   bcrypt/argon2 are not available in Workers Web Crypto. Revisit if a
   Workers-compatible Argon2 becomes available.
4. **Session storage in `localStorage`.** Bearer tokens are not cookies, so
   CSRF is not applicable, but any XSS would expose them. Mitigated by CSP and
   output escaping; keep both under review.
5. **Self-registration is not payment-gated.** `POST /api/auth/register`
   still creates accounts without a purchase (approved in M2). Decide whether
   to gate it on a confirmed payment or retire it in favour of webhook
   provisioning plus recovery.
6. **Account access depends on email.** Provisioned accounts have no usable
   password; customers need the recovery email (Resend configuration) to get
   in. Until configured, access requires manual operator help.
7. **`SESSION_SECRET` and `STRIPE_SECRET_KEY` are declared but unused** in the
   current code (webhook verification uses the endpoint secret; sessions are
   opaque tokens). Remove them from configuration or use them before launch.
8. **Data portability and retention jobs are not implemented.** GDPR export
   and the 3-year feedback deletion need a scheduled job using the existing
   feedback timestamp.
9. **D1 is single-region** with Cloudflare-managed backups; verify the
   production region and consider periodic exports.

No critical vulnerabilities were found in the automated audit. Items above
are configuration or hardening decisions for the human owner.
