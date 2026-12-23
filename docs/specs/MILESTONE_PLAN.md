# Tip-Policy Kit — Milestone Plan

## Milestone 1: Architecture and Repository Foundation
**Goal:** Establish repository structure, tooling, and deployment pipeline.
**Deliverables:**
- Repository scaffold (frontend + backend)
- Cloudflare Pages + Workers + D1 configuration
- GitHub Actions CI
- README, CLAUDE.md, .env.example
- Wrangler configuration
**Acceptance:** `wrangler dev` runs locally; Pages build succeeds.

## Milestone 2: Database and Authentication
**Goal:** D1 schema deployed; user auth working end-to-end.
**Deliverables:**
- Migration files for all tables
- Register/login/logout/reset-password endpoints
- Session management
- Auth middleware
- Tests for auth flows
**Acceptance:** User can register, login, access protected route, logout.

## Milestone 3: Landing Page and Onboarding
**Goal:** Marketing landing page and business profile onboarding.
**Deliverables:**
- Landing page (hero, features, pricing, CTA, disclaimer)
- Privacy policy and terms pages
- Business onboarding form
- Business profile CRUD
**Acceptance:** Landing page renders; onboarding saves business profile.

## Milestone 4: Payment and Customer Access
**Goal:** Stripe Payment Link checkout with verified webhook provisioning.
**Deliverables:**
- Stripe Payment Link integration
- Webhook handler with signature verification
- Account provisioning on payment confirmation
- Payment status tracking
- Tests for webhook (success, duplicate, invalid signature)
**Acceptance:** Test payment creates user + business; unverified payments do not.

## Milestone 5: Staff Consultation Engine
**Goal:** Employers create consultations; staff submit feedback via unique URL.
**Deliverables:**
- Consultation CRUD (employer)
- Unique consultation URL generation
- Public submission form (Turnstile protected)
- Duplicate submission prevention
- Open/close consultation
**Acceptance:** Staff can submit feedback; employer can view submissions; duplicates blocked.

## Milestone 6: Anonymised Summary Engine
**Goal:** Generate and publish anonymised feedback summaries.
**Deliverables:**
- Theme extraction (keyword-based, no LLM required for MVP)
- Summary generation with agreement/disagreement areas
- k-anonymity enforcement (≥5 per theme)
- Employer review/edit before publish
- Download/share published summary
**Acceptance:** Summary generated; no identifying info; publish flow works.

## Milestone 7: Policy Generator
**Goal:** Generate editable policy drafts from business + consultation data.
**Deliverables:**
- Policy template engine (proposed/revised/final)
- Section generation (arrangements, allocation, timing, responsibilities)
- Editable draft in dashboard
- PDF/DOCX export
**Acceptance:** Policy generated; editable; downloadable.

## Milestone 8: Permanent Dashboard
**Goal:** Full customer dashboard with all records.
**Deliverables:**
- Dashboard layout with navigation
- Business profile, consultation history, status
- Feedback summaries, policy versions
- Downloadable documents, review dates
**Acceptance:** All sections functional; data persisted.

## Milestone 9: Review Tracking and Reminders
**Goal:** Three-year review cycle with automated reminders.
**Deliverables:**
- Next review date calculation (finalised_at + 3 years)
- Cron-triggered reminder emails
- Advance + due notifications
- Record completed review (creates new version)
- Historical version preservation
**Acceptance:** Reminder fires on schedule; review completion tracked.

## Milestone 10: Security Testing and Launch Preparation
**Goal:** Harden and prepare for launch.
**Deliverables:**
- Security audit (IDOR, injection, auth bypass)
- Penetration testing of consultation URLs
- Mobile responsiveness testing
- E2E test suite
- Launch checklist
**Acceptance:** All tests pass; no critical vulnerabilities.