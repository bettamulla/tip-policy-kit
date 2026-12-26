-- Vailmoot — owner-written response and outcome per consultation theme point.
-- Shown to staff in the published summary; frozen once published.
CREATE TABLE IF NOT EXISTS consultation_theme_outcomes (
  consultation_id TEXT NOT NULL REFERENCES consultations(id),
  theme TEXT NOT NULL,
  response_text TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (consultation_id, theme)
);
