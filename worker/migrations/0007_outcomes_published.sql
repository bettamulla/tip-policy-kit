-- Vailmoot — when owner theme responses were published to staff.
-- Set by "Publish responses to staff" or by publishing the summary;
-- once set, responses are frozen and visible to staff.
ALTER TABLE consultations ADD COLUMN outcomes_published_at TEXT;
