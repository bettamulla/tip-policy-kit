# Tip-Policy Kit — Database Schema (Cloudflare D1 / SQLite)

## Tables

### users
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| email | TEXT | UNIQUE, NOT NULL |
| password_hash | TEXT | NOT NULL (bcrypt/argon2) |
| role | TEXT | NOT NULL DEFAULT 'business_owner' |
| created_at | TEXT (ISO 8601) | NOT NULL |
| updated_at | TEXT (ISO 8601) | NOT NULL |

### businesses
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| user_id | TEXT | FK → users.id, NOT NULL |
| name | TEXT | NOT NULL |
| business_type | TEXT | NOT NULL |
| workplace_location | TEXT | NOT NULL |
| jurisdiction | TEXT | NOT NULL |
| worker_count | INTEGER | NOT NULL |
| tipping_arrangements | TEXT | JSON |
| existing_policy_status | TEXT | |
| consultation_required | INTEGER | BOOLEAN |
| created_at | TEXT | NOT NULL |
| updated_at | TEXT | NOT NULL |

### payments
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| business_id | TEXT | FK → businesses.id, NULLABLE (linked after payment) |
| stripe_session_id | TEXT | UNIQUE, NOT NULL |
| stripe_payment_intent | TEXT | |
| amount | INTEGER | NOT NULL (pence) |
| currency | TEXT | NOT NULL DEFAULT 'gbp' |
| status | TEXT | NOT NULL (pending/confirmed/refunded) |
| created_at | TEXT | NOT NULL |

### consultations
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| business_id | TEXT | FK → businesses.id, NOT NULL |
| consultation_type | TEXT | NOT NULL (proposed_policy / policy_revision) |
| title | TEXT | NOT NULL |
| description | TEXT | |
| opens_at | TEXT | NOT NULL |
| closes_at | TEXT | NOT NULL |
| status | TEXT | NOT NULL (draft/open/closed/published) |
| representative_involved | INTEGER | BOOLEAN DEFAULT 0 |
| created_at | TEXT | NOT NULL |
| updated_at | TEXT | NOT NULL |

### consultation_submissions
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| consultation_id | TEXT | FK → consultations.id, NOT NULL |
| submission_hash | TEXT | NOT NULL (dedup, no PII) |
| feedback_text | TEXT | NOT NULL |
| themes | TEXT | JSON (extracted themes) |
| created_at | TEXT | NOT NULL |

### consultation_summaries
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| consultation_id | TEXT | FK → consultations.id, UNIQUE, NOT NULL |
| summary_text | TEXT | NOT NULL |
| themes_json | TEXT | JSON |
| agreement_areas | TEXT | |
| disagreement_areas | TEXT | |
| published_at | TEXT | NULLABLE |
| created_at | TEXT | NOT NULL |

### policies
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| business_id | TEXT | FK → businesses.id, NOT NULL |
| consultation_id | TEXT | FK → consultations.id, NULLABLE |
| policy_type | TEXT | NOT NULL (proposed/revised/final) |
| version | INTEGER | NOT NULL DEFAULT 1 |
| content | TEXT | NOT NULL (JSON or markdown) |
| status | TEXT | NOT NULL (draft/final) |
| finalised_at | TEXT | NULLABLE |
| next_review_date | TEXT | NULLABLE |
| created_at | TEXT | NOT NULL |
| updated_at | TEXT | NOT NULL |

### review_reminders
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| policy_id | TEXT | FK → policies.id, NOT NULL |
| reminder_type | TEXT | NOT NULL (advance / due) |
| scheduled_at | TEXT | NOT NULL |
| sent_at | TEXT | NULLABLE |
| status | TEXT | NOT NULL (scheduled/sent/failed) |
| created_at | TEXT | NOT NULL |

### sessions
| Column | Type | Constraints |
|--------|------|-------------|
| id | TEXT (UUID) | PK |
| user_id | TEXT | FK → users.id, NOT NULL |
| token_hash | TEXT | NOT NULL |
| expires_at | TEXT | NOT NULL |
| created_at | TEXT | NOT NULL |

## Indexes
- users(email)
- businesses(user_id)
- consultations(business_id)
- consultation_submissions(consultation_id)
- policies(business_id)
- review_reminders(policy_id, scheduled_at)
- sessions(user_id, expires_at)

## Notes
- All IDs are UUIDs (text).
- Timestamps stored as ISO 8601 strings.
- JSON columns store serialized JSON.
- No raw PII stored in consultation_submissions beyond hashed dedup token.
- Anonymisation enforced at application layer; schema supports it.