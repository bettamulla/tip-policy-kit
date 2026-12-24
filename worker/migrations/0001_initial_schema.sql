-- Vailmoot: fair tip consultations — Initial D1 schema
-- Source of truth: docs/specs/DATABASE_SCHEMA.md
-- All IDs are UUID text; all timestamps are ISO 8601 strings.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'business_owner',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  business_type TEXT NOT NULL,
  workplace_location TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  worker_count INTEGER NOT NULL,
  tipping_arrangements TEXT,
  existing_policy_status TEXT,
  consultation_required INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  business_id TEXT REFERENCES businesses(id),
  stripe_session_id TEXT NOT NULL UNIQUE,
  stripe_payment_intent TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'gbp',
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS consultations (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  consultation_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  opens_at TEXT NOT NULL,
  closes_at TEXT NOT NULL,
  status TEXT NOT NULL,
  representative_involved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS consultation_submissions (
  id TEXT PRIMARY KEY,
  consultation_id TEXT NOT NULL REFERENCES consultations(id),
  submission_hash TEXT NOT NULL,
  feedback_text TEXT NOT NULL,
  themes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS consultation_summaries (
  id TEXT PRIMARY KEY,
  consultation_id TEXT NOT NULL UNIQUE REFERENCES consultations(id),
  summary_text TEXT NOT NULL,
  themes_json TEXT,
  agreement_areas TEXT,
  disagreement_areas TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policies (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  consultation_id TEXT REFERENCES consultations(id),
  policy_type TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  content TEXT NOT NULL,
  status TEXT NOT NULL,
  finalised_at TEXT,
  next_review_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_reminders (
  id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL REFERENCES policies(id),
  reminder_type TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  sent_at TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_businesses_user_id ON businesses(user_id);
CREATE INDEX IF NOT EXISTS idx_consultations_business_id ON consultations(business_id);
CREATE INDEX IF NOT EXISTS idx_consultation_submissions_consultation_id ON consultation_submissions(consultation_id);
CREATE INDEX IF NOT EXISTS idx_policies_business_id ON policies(business_id);
CREATE INDEX IF NOT EXISTS idx_review_reminders_policy_id_scheduled_at ON review_reminders(policy_id, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id_expires_at ON sessions(user_id, expires_at);
