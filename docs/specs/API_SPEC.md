# Tip-Policy Kit — API Specification

Base URL: `https://api.tip-policy-kit.<domain>` (Cloudflare Worker)
Authentication: Bearer token (session token) in Authorization header.
All responses JSON. Errors: `{ "error": "message", "code": "ERROR_CODE" }`.

## Auth Endpoints

### POST /api/auth/register
Create account after payment verification. Body: `{ email, password }`. Returns `{ token, user }`.

### POST /api/auth/login
Body: `{ email, password }`. Returns `{ token, user }`.

### POST /api/auth/logout
Revokes session. Returns 204.

### POST /api/auth/forgot-password
Body: `{ email }`. Sends reset link. Returns 202 (always, to avoid enumeration).

### POST /api/auth/reset-password
Body: `{ token, password }`. Returns 204.

## Business Endpoints (auth required)

### GET /api/business
Returns current user's business profile.

### PUT /api/business
Update business profile. Body: partial business fields.

## Consultation Endpoints

### POST /api/consultations
Create consultation (auth required). Body: `{ consultation_type, title, description, opens_at, closes_at, representative_involved }`. Returns consultation.

### GET /api/consultations
List business's consultations (auth required).

### GET /api/consultations/:id
Get consultation detail (auth required).

### PUT /api/consultations/:id
Update consultation (auth required, owner only).

### POST /api/consultations/:id/close
Close consultation (auth required).

### GET /api/consultations/:id/submissions
List anonymised submissions summary (auth required).

### POST /api/consultations/:id/submissions
Public endpoint (Turnstile protected). Body: `{ feedback_text }`. Returns 201. Rate limited. Dedup via submission hash.

### GET /api/consultations/:id/summary
Get anonymised summary (auth required for employer; public if published).

### POST /api/consultations/:id/summary/generate
Trigger summary generation (auth required).

### PUT /api/consultations/:id/summary
Review/edit summary before publish (auth required).

### POST /api/consultations/:id/summary/publish
Publish summary (auth required).

## Policy Endpoints (auth required)

### POST /api/policies
Create policy draft. Body: `{ business_id, consultation_id, policy_type }`. Returns policy.

### GET /api/policies
List business policies.

### GET /api/policies/:id
Get policy detail.

### PUT /api/policies/:id
Update policy content.

### POST /api/policies/:id/finalise
Finalise policy, set next_review_date = finalised_at + 3 years.

### GET /api/policies/:id/download
Download policy as PDF/DOCX.

## Payment Endpoints

### POST /api/payments/webhook
Stripe webhook handler. Verifies signature. Creates user + business on payment success.

### GET /api/payments/status
Check payment status (auth required).

## Reminder Endpoints (internal/cron)

### POST /api/cron/reminders
Cron-triggered endpoint. Sends due reminders. Protected by cron secret.

## Utility

### GET /api/health
Health check. Returns `{ status: "ok" }`.