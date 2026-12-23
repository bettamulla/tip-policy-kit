# Tip-Policy Kit — Master Product Specification

## 1. Product Overview

**Product Name:** Tip-Policy Kit
**Tagline:** Tipping-policy consultation and documentation for UK hospitality and service businesses.

**Target Customers:**
- Independent cafés
- Bars and pubs
- Hair salons
- Beauty salons
- Other eligible UK hospitality and service businesses

**Business Model:** £29 one-off purchase, permanent business dashboard, saved consultation records, policy document generation, anonymised feedback summaries, three-year review tracking and reminders.

**Nature:** Self-service SaaS. NOT a legal advisory service.

## 2. Legal Context

The Employment Rights Act 2025 introduces changes to tipping-policy consultation requirements from 1 January 2027.

### Core Capabilities
1. Employers must consult workers before creating or revising a tipping policy.
2. Consultation feedback must be considered.
3. An anonymised summary of consultation views must be made available to affected workers.
4. Employers must maintain a written tipping policy where required.
5. Policies must be reviewed at least every three years.

### Legal Guardrails
- Establish which legal jurisdiction applies; do not assume every business is within scope.
- Include representative consultation where applicable.
- Do not represent submission of a form as automatic legal compliance.
- Do not generate fictional consultation responses.
- Make clear that employers remain responsible for genuine consultation and final decisions.
- Design the summary-sharing feature to accommodate all workers at the relevant workplace.
- Provide appropriate warnings where the employer has not completed required steps.
- Use official legislation, GOV.UK and Acas guidance as authoritative sources.
- Flag any legal uncertainty rather than inventing an interpretation.

## 3. Technical Architecture

### Stack
| Layer | Technology |
|-------|-----------|
| Frontend hosting | Cloudflare Pages |
| Backend | Cloudflare Workers |
| Database | Cloudflare D1 (SQLite) |
| Checkout | Stripe Payment Links |
| Payment verification | Stripe Webhooks |
| Source control | GitHub |
| Spam protection | Cloudflare Turnstile |
| Scheduled reminders | Cloudflare Workers Cron |
| Email delivery | Transactional email provider (e.g. Resend/MailChannels) |

### Principles
- Economical; compatible with free-tier limits wherever possible.
- Do not assume every component remains free at scale.
- Avoid unnecessary dependencies and excessive architectural complexity.

## 4. Product Functionality

### A. Landing Page
- Explain the product, who it serves, and the 2027 requirements accurately.
- Display £29 one-off price.
- Clear purchase CTA.
- Privacy policy and terms.
- Appropriate legal disclaimer.

### B. Customer Purchase and Access
- Stripe checkout via Payment Links.
- Verified webhook processing.
- Create customer/business account after confirmed payment.
- Prevent unauthorised dashboard access.
- Secure login and account recovery.
- Avoid trusting client-side payment confirmation.

### C. Business Onboarding
Collect: business name, business type, workplace location, applicable jurisdiction, number of workers, tipping arrangements, existing policy status, policy creation/review requirements, relevant consultation arrangements.
Do not collect unnecessary personal information.

### D. Staff Consultation
- Generate unique consultation URL.
- Allow staff to submit feedback.
- Support proposed policy consultation and policy revision consultation.
- Support representative involvement where appropriate.
- Define opening and closing dates.
- Allow employers to close consultation.
- Prevent unauthorised access to submissions.
- Prevent duplicate submissions where reasonably possible without unnecessarily identifying staff.

### E. Anonymised Feedback Summary
- Summarise consultation feedback.
- Group similar themes.
- Identify areas of agreement and disagreement.
- Avoid exposing identifying information.
- Protect against identification through small groups or distinctive comments.
- Never invent responses or opinions.
- Allow employer review before publication.
- Allow download and sharing with workers.

### F. Policy Generator
Generate editable draft based on: business information, tipping arrangements, proposed distribution arrangements, relevant employer decisions, consultation findings, applicable statutory guidance.
Support: proposed policy, revised policy, final policy.
Include: tipping arrangements, allocation and distribution, payment timing, responsibilities, other applicable information.
Do not claim the document guarantees compliance.

### G. Permanent Dashboard
Customers retain access after purchasing.
Includes: business profile, consultation history, consultation status, feedback summaries, policy versions, downloadable documents, review dates, reminder status.

### H. Three-Year Review Reminders
- Track policy creation and review dates.
- Calculate next review date correctly (3 years from policy finalisation/approval, NOT purchase date).
- Store reminder preferences.
- Schedule automated reminders.
- Provide advance notification.
- Allow employer to record completed review.
- Preserve historical policy versions.

## 5. Data Protection and Security

Treat employee feedback as potentially sensitive personal data.

### Requirements
- Data minimisation.
- Appropriate lawful basis and privacy notice requirements.
- Retention and deletion policies.
- Role-based access.
- Secure authentication.
- Protection against IDOR.
- Input validation.
- Rate limiting.
- Secure session handling.
- Encryption in transit.
- Appropriate database access restrictions.
- Backup and recovery considerations.
- Do not expose raw employee feedback publicly.

### Anonymisation
- Genuine anonymisation, not merely removal of names.
- Consider risk of identifying individuals through small-group responses, unique events, or writing style.
- Business must understand its data-protection responsibilities.

## 6. Development Priorities

Build order:
1. Architecture and repository foundation.
2. Database and authentication.
3. Landing page and onboarding.
4. Payment and customer access.
5. Staff consultation engine.
6. Anonymised summary engine.
7. Policy generation.
8. Permanent dashboard.
9. Review tracking and reminders.
10. Security testing and launch preparation.

Do not build every feature at once. Prioritise reliable customer journey over unnecessary features.

## 7. Quality Control

Require: unit tests, integration tests, payment webhook tests, access-control tests, consultation workflow tests, anonymisation tests, PDF generation tests, reminder scheduling tests, mobile responsiveness tests, end-to-end tests.

A feature is not complete merely because it renders correctly.

## 8. Commercial Objective

Initial target: five paying businesses.
Product must be: easy to understand, easy to purchase, easy to configure, easy for staff to use, useful without human intervention, economical to operate. Do not overengineer the MVP.

## 9. Agent Coordination

- Architecture: Claude Code (Lead Architect)
- Implementation: OpenCode
- Testing: OpenCode
- Independent review: Claude Code
- Version control: GitHub
- Conflicting changes: Separate branches
- Production deployment: Human approval
- Payments and secrets: Human-controlled configuration

Communicate via written specs, explicit task descriptions, database/API contracts, Git commits, review reports, acceptance criteria.

Do not issue vague instructions. Do not allow both agents to modify the same working tree simultaneously. Use separate branches or controlled sequential changes. Do not silently change architecture.

## 10. First Action (Completed)

Repository inspected. Architecture, database schema, API spec, security model, milestone plan, and first implementation task produced.
