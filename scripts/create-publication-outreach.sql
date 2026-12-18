-- Publication outreach sequences: one row per paper whose school counselor has
-- been mailed. Mail 1 is sent from the portal popup, which creates the row;
-- mails 2 to 4 are sent by the daily cron (/api/cron/send-publication-followups)
-- in the same Gmail thread, until the counselor replies or the row is stopped.
--
-- Applied by hand, like the other scripts here. Nothing in it touches existing
-- tables: it only adds this one and refers to papers_submitted.

CREATE TABLE IF NOT EXISTS publication_outreach (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- One sequence per paper. Deleting the paper removes its sequence.
  paper_id           uuid NOT NULL UNIQUE REFERENCES papers_submitted(id) ON DELETE CASCADE,

  -- Whose inbox the mails go out from (decided by the student's country).
  sender             text NOT NULL CHECK (sender IN ('Nicki', 'Muskaan')),

  -- Who gets them, copied at the time mail 1 is sent so a later edit to the
  -- paper cannot redirect the follow-ups.
  to_email           text NOT NULL,
  counselor_name     text,
  student_name       text NOT NULL,
  paper_url          text NOT NULL,

  -- Mail 1 as sent (subject may have been edited). Follow-ups reply to it.
  first_subject      text NOT NULL,
  gmail_thread_id    text NOT NULL,
  first_message_id   text,            -- the Message-ID header, for In-Reply-To

  -- The text of all four mails as the team wrote them: {"1": "...", "2": "...", "3": "...", "4": "..."}.
  -- Mail 1 is what was sent; mails 2 to 4 are what the cron will send (still editable
  -- until their turn comes). Follow-ups reuse mail 1's subject.
  mail_bodies        jsonb NOT NULL DEFAULT '{}'::jsonb,

  -- How far along: the number of mails sent so far (1 to 4).
  step               smallint NOT NULL DEFAULT 1 CHECK (step BETWEEN 1 AND 4),
  status             text NOT NULL DEFAULT 'Active'
                       CHECK (status IN ('Active', 'Replied', 'Bounced', 'Stopped', 'Completed')),
  -- When the next mail is due; empty once the sequence is no longer Active.
  next_send_at       timestamptz,
  -- Every mail sent: [{"step":1,"at":"...","message_id":"..."}, ...]
  sent_log           jsonb NOT NULL DEFAULT '[]'::jsonb,

  started_by         text,            -- who pressed Send on mail 1 (team name)
  stopped_reason     text,            -- e.g. "Counselor replied", "Stopped by <name>", "Unsubscribed"
  stopped_at         timestamptz,

  -- Claimed by the cron run that is sending the next mail, so two overlapping
  -- runs can never send the same mail twice. Cleared when the send finishes.
  claimed_at         timestamptz,

  -- A sequence started while PUBLICATION_EMAIL_TEST_TO was set: the mails went to
  -- the test address, so it is kept apart from real sequences.
  is_test            boolean NOT NULL DEFAULT false,

  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  -- An Active sequence always knows when its next mail is due.
  CONSTRAINT publication_outreach_active_has_next
    CHECK (status <> 'Active' OR next_send_at IS NOT NULL)
);

-- The cron looks for Active sequences that are due.
CREATE INDEX IF NOT EXISTS idx_publication_outreach_due
  ON publication_outreach (next_send_at) WHERE status = 'Active';

CREATE OR REPLACE FUNCTION publication_outreach_touch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_publication_outreach_touch ON publication_outreach;
CREATE TRIGGER trg_publication_outreach_touch
  BEFORE UPDATE ON publication_outreach
  FOR EACH ROW EXECUTE FUNCTION publication_outreach_touch();

-- Counselor email addresses: reachable only through the portal's direct
-- Postgres connection, never through the Data API.
ALTER TABLE publication_outreach ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON publication_outreach FROM anon, authenticated;
