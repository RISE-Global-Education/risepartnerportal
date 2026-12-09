-- Active / inactive status for mentors, in the RISE LMS (Supabase) database.
--
-- REVIEW ONLY until the LMS owner approves: this changes a shared database,
-- and other LMS code reads mentor_details. Apply by hand (Supabase SQL editor).
--
-- Safe to re-run: every statement is idempotent. Everyone starts ACTIVE, so
-- nothing changes in behaviour the moment this is applied. Who is made
-- inactive is a separate, reviewed step (see the bottom of this file).
--
-- Only Mentor Success may change a mentor's status. That is enforced in the
-- portal's API route (this database connection bypasses RLS), not here.

BEGIN;

-- 1. The status itself, on the table that already holds one row per mentor.
--    When, by whom and why live in mentor_status_history (step 2), not here.
ALTER TABLE mentor_details
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- 2. History: one row per change, so "who deactivated this mentor, and why?"
--    always has an answer. Rows are only ever inserted.
CREATE TABLE IF NOT EXISTS mentor_status_history (
  id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profile_id  uuid        NOT NULL REFERENCES profiles (id),
  is_active   boolean     NOT NULL,          -- the status it was changed TO
  changed_by  text        NOT NULL,          -- team member's name
  reason      text,
  changed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mentor_status_history_profile_idx
  ON mentor_status_history (profile_id, changed_at DESC);

-- Same posture as the other LMS tables: RLS on, no policies, so only the
-- table owner (the portal's connection) can read or write.
ALTER TABLE mentor_status_history ENABLE ROW LEVEL SECURITY;

-- 3. One definition of "active mentor", for the Finder and for mentor mapping.
--    Deliberately minimal: mentor_details also holds bank, passport and address
--    columns, which must never be reachable through this view.
--
--    LEFT JOIN: a mentor profile with no mentor_details row (none is created
--    here, on purpose) counts as active, because everyone starts active.
CREATE OR REPLACE VIEW active_mentors AS
SELECT p.id        AS profile_id,
       d.mentor_id AS mentor_id
  FROM profiles p
  LEFT JOIN mentor_details d ON d.profile_id = p.id
 WHERE p.role = 'mentor'
   AND COALESCE(d.is_active, true);

-- A view runs with its owner's rights by default, which would sidestep the
-- RLS above. Make it respect the caller's rights and close it to the API roles.
ALTER VIEW active_mentors SET (security_invoker = true);
REVOKE ALL ON active_mentors FROM anon, authenticated;

COMMIT;

-- ---------------------------------------------------------------------------
-- NOT part of this migration:
--   * Two data problems in the LMS, for its owner to fix (no data is changed
--     here): mentor "Mohammad Amaan" has no mentor_details row, while the row
--     carrying his mentor ID (MENTOR0904) points at a profile with role
--     'parent'; and a mentor_details row points at a 'student' profile. The
--     portal creates a mentor's row only if Mentor Success switches that
--     mentor's status.
--
-- Also to do after review, with the Product Manager:
--   * Marking the ~54 mentors Airtable shows as "Removed" inactive. That needs
--     Airtable data, so it is done by a script that writes a reviewable .sql
--     file, and lists any mentor it cannot match.
--   * Clearing or regenerating existing AI suggestions that name a mentor who
--     is now inactive (mam_mentor_suggestions, mentor_shortlists), and
--     deciding what happens to open mentor_invitations.
--   * Making the LMS mentor-mapping code read active_mentors (or filter on
--     mentor_details.is_active) when it builds its candidate list.
-- ---------------------------------------------------------------------------
