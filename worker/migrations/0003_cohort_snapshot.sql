-- Vailmoot — cohort snapshot and invitation evidence.
-- Aggregate counts only: no individual staff tracking is stored.
ALTER TABLE consultations ADD COLUMN eligible_worker_count INTEGER;
ALTER TABLE consultations ADD COLUMN invite_method TEXT;
ALTER TABLE consultations ADD COLUMN notified_at TEXT;
ALTER TABLE consultations ADD COLUMN closed_at TEXT;
