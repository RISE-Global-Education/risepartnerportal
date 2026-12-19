-- Adds the per-sequence mail texts to a publication_outreach table that was created
-- before they existed. Safe to run twice; touches no other table.
ALTER TABLE publication_outreach
  ADD COLUMN IF NOT EXISTS mail_bodies jsonb NOT NULL DEFAULT '{}'::jsonb;
