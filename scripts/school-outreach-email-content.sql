-- Run once in the Supabase SQL editor, after school-outreach-sequence.sql.
-- Safe to re-run. Run it BEFORE deploying the Edge Function and the portal
-- that use it.
--
-- The emails the admin approved for one lead when clicking Send:
--   { "subject": "...", "emails": ["...", "...", "..."], "gapDays": [3, 3] }
-- Null on rows queued before this column existed: those are sent the base
-- template from supabase/functions/school-outreach/email.ts.
ALTER TABLE school_counselor_outreach
  ADD COLUMN IF NOT EXISTS email_content jsonb;
