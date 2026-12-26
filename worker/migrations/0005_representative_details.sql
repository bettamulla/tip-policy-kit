-- Vailmoot — representative details: who was involved and from when.
ALTER TABLE consultations ADD COLUMN representative_name TEXT;
ALTER TABLE consultations ADD COLUMN representative_role TEXT;
ALTER TABLE consultations ADD COLUMN representative_involved_at TEXT;
