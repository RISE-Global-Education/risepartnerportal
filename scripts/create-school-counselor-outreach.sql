-- Run once in the Supabase SQL editor. Safe to re-run.
-- Backs the School Counselor Outreach tab (Partners section, admin view).
--
-- The leads themselves are NOT stored here: the tab reads Direct students
-- live from the LMS (programs.counselor_id = 'PR1125'). A row is written only
-- when someone clicks Send, recording the school counselor (POC) the outreach
-- went to, whose inbox it was sent from, and the outreach status. A program
-- with no row here is Pending and has not been sent.
--
-- Then run school-outreach-sequence.sql, which adds the email sequence columns,
-- the full status list and the pg_cron job.

CREATE TABLE IF NOT EXISTS school_counselor_outreach (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- programs.id. No foreign key on purpose: this table must not block or
  -- cascade from changes to the LMS's own tables.
  program_id         text NOT NULL UNIQUE,
  poc_name           text NOT NULL,
  poc_designation    text NOT NULL,
  poc_email          text NOT NULL,
  assigned_to        text NOT NULL CHECK (assigned_to IN ('Nicki', 'Muskaan')),
  outreach_status    text NOT NULL DEFAULT 'Pending'
                     CHECK (outreach_status IN ('Pending', 'In Progress', 'Completed')),
  sent_at            timestamptz NOT NULL DEFAULT now(),
  status_updated_at  timestamptz
);

-- Same as every portal table: RLS on with no policies, so the anon and
-- authenticated API roles read nothing. The portal connects as the table
-- owner, which RLS does not apply to.
ALTER TABLE school_counselor_outreach ENABLE ROW LEVEL SECURITY;
