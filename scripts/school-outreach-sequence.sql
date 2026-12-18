-- Run once in the Supabase SQL editor, after create-school-counselor-outreach.sql.
-- Safe to re-run.
--
-- Turns school_counselor_outreach into the queue for the three-email sequence
-- the school-outreach Edge Function sends (supabase/functions/school-outreach).
-- The portal's Send inserts a row at step 0 and calls the function, which
-- sends Email 1 at once. pg_cron then calls the function for Emails 2 and 3,
-- three business days apart, and the sequence stops when the counselor
-- replies. pg_cron never sends Email 1.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
ALTER TABLE school_counselor_outreach
  -- Copied from the LMS when Send is clicked, so all three emails agree.
  ADD COLUMN IF NOT EXISTS student_name  text,
  ADD COLUMN IF NOT EXISTS student_grade text,
  ADD COLUMN IF NOT EXISTS school_name   text,
  -- The Gmail thread of Email 1. The function reads it to see how many
  -- emails went out and whether the counselor replied.
  ADD COLUMN IF NOT EXISTS thread_id     text,
  -- For the portal: the last email sent (0 = queued, 1-3) and when the next is due.
  ADD COLUMN IF NOT EXISTS step          smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_send_at  timestamptz,
  ADD COLUMN IF NOT EXISTS replied_at    timestamptz,
  -- When the function looks at the lead again; null = finished.
  ADD COLUMN IF NOT EXISTS next_check_at timestamptz,
  ADD COLUMN IF NOT EXISTS attempts      smallint NOT NULL DEFAULT 0,  -- failures in a row
  ADD COLUMN IF NOT EXISTS last_error    text,
  ADD COLUMN IF NOT EXISTS processing_at timestamptz;  -- claimed by a running function

ALTER TABLE school_counselor_outreach DROP CONSTRAINT IF EXISTS school_counselor_outreach_step_check;
ALTER TABLE school_counselor_outreach
  ADD CONSTRAINT school_counselor_outreach_step_check CHECK (step BETWEEN 0 AND 3);

-- Pending means no email has been queued (the portal shows Pending for a
-- program with no row at all). Stopped is set by the admin.
ALTER TABLE school_counselor_outreach DROP CONSTRAINT IF EXISTS school_counselor_outreach_outreach_status_check;
ALTER TABLE school_counselor_outreach
  ADD CONSTRAINT school_counselor_outreach_outreach_status_check CHECK (outreach_status IN
    ('Pending', 'In Progress', 'Replied', 'Bounced', 'Completed', 'Failed', 'Stopped'));

-- The function's only query: due leads still in progress.
CREATE INDEX IF NOT EXISTS school_counselor_outreach_due_idx
  ON school_counselor_outreach (next_check_at)
  WHERE outreach_status = 'In Progress';

-- ---------------------------------------------------------------------------
-- Trigger: every 15 minutes, pg_cron asks the Edge Function to work through
-- the follow-ups that are due (leads that already have a thread, i.e. Email 1
-- went out from the portal's Send). The function answers at once (202) and
-- works in the background.
--
-- Create two vault secrets first (Project Settings > Vault):
--   school_outreach_function_url     https://<project-ref>.supabase.co/functions/v1/Portal-school-outreach
--   school_outreach_function_secret  a long random string; the SAME value as the
--                                    function's OUTREACH_FUNCTION_SECRET and the
--                                    portal's SCHOOL_OUTREACH_FUNCTION_SECRET
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION run_school_outreach()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  url    text;
  secret text;
BEGIN
  -- Nothing to do: skip the HTTP call entirely.
  IF NOT EXISTS (
    SELECT 1 FROM school_counselor_outreach
    WHERE outreach_status = 'In Progress' AND thread_id IS NOT NULL AND next_check_at <= now()
  ) THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO url
    FROM vault.decrypted_secrets WHERE name = 'school_outreach_function_url';
  SELECT decrypted_secret INTO secret
    FROM vault.decrypted_secrets WHERE name = 'school_outreach_function_secret';

  IF url IS NULL OR secret IS NULL THEN
    RAISE WARNING 'run_school_outreach: vault secrets school_outreach_function_url and school_outreach_function_secret must both exist';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-outreach-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
END;
$$;

-- Scheduling under an existing name replaces that job, so this is re-runnable.
SELECT cron.schedule('school-outreach', '*/15 * * * *', $$SELECT run_school_outreach();$$);

-- Useful checks:
--   SELECT * FROM cron.job_run_details WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'school-outreach') ORDER BY start_time DESC LIMIT 10;
--   SELECT id, status_code, content FROM net._http_response ORDER BY created DESC LIMIT 10;
--   SELECT program_id, outreach_status, step, next_check_at, attempts, last_error FROM school_counselor_outreach ORDER BY sent_at DESC;
