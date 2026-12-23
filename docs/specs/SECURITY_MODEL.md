# Tip-Policy Kit — Security Model

## Authentication
- Passwords hashed with argon2/bcrypt (cost factor appropriate).
- Session tokens: random 256-bit, stored as SHA-256 hash in DB, returned to client as opaque token.
- Sessions expire after 7 days of inactivity; absolute max 30 days.
- Password reset tokens: single-use, expire in 1 hour.

## Authorisation
- Role-based: business_owner, admin (future).
- Every resource query scoped to authenticated user's business_id.
- IDOR protection: verify ownership on every request; never trust client-supplied IDs alone.

## Input Validation
- All inputs validated server-side (Zod or similar).
- Sanitise HTML/markdown in policy content.
- Reject oversized payloads (max body size limits).

## Rate Limiting
- Login: 5 attempts per 15 min per IP.
- Consultation submissions: 3 per hour per IP + Turnstile.
- API general: 100 req/min per user.

## Data Protection
- Employee feedback treated as sensitive personal data.
- No raw feedback exposed publicly; only anonymised summaries.
- Anonymisation: remove names, identifiers, small-group risk (k-anonymity ≥ 5).
- Retention: feedback retained 3 years then deleted; configurable.
- Encryption in transit: TLS everywhere.
- Database access: only via Worker binding, no public D1 access.

## Payment Security
- Never trust client-side payment confirmation.
- Webhook signature verification (Stripe).
- Idempotent webhook processing (stripe_session_id unique).

## Consultation Access
- Unique consultation URLs with unguessable tokens (UUID v4 + secret).
- Submissions prevent duplicate via submission hash (IP + consultation + time bucket).
- Close consultation prevents further submissions.

## Secrets Management
- All secrets in Cloudflare environment variables / encrypted secrets.
- Never commit secrets to git.

## Backup & Recovery
- D1 automatic backups (Cloudflare).
- Export capability for business data (GDPR data portability).