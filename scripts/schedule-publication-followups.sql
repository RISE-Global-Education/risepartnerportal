-- Daily trigger for the publication follow-up mails (Supabase pg_cron + pg_net).
-- Mirrors the invoice reconcile job in create-counselor-invoices.sql and uses the
-- SAME two vault secrets, so nothing new needs creating if that job already runs:
--   portal_base_url     the address of the deployed portal (the host serving /api)
--   portal_cron_secret  the same value as CRON_WEBHOOK_SECRET on the portal
--
-- Runs Monday to Friday only: follow-ups are never sent on a Saturday or Sunday.
-- (The portal route also refuses to send on a weekend, in IST, as a second guard.)
--
-- Run this only once the portal with the follow-up route is deployed and
-- PUBLICATION_EMAILS_ENABLED is set there. pg_cron runs in UTC; 9:00 AM IST is
-- 03:30 UTC all year, and the function double-checks the India hour.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION send_publication_followups()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  secret   text;
  base_url text;
BEGIN
  IF EXTRACT(hour FROM (now() AT TIME ZONE 'Asia/Kolkata')) <> 9
     OR EXTRACT(isodow FROM (now() AT TIME ZONE 'Asia/Kolkata')) > 5 THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO secret
    FROM vault.decrypted_secrets WHERE name = 'portal_cron_secret';
  SELECT decrypted_secret INTO base_url
    FROM vault.decrypted_secrets WHERE name = 'portal_base_url';

  IF secret IS NULL OR base_url IS NULL THEN
    RAISE WARNING 'send_publication_followups: vault secrets portal_cron_secret and portal_base_url must both exist';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := rtrim(base_url, '/') || '/api/cron/send-publication-followups',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
END;
$$;

SELECT cron.schedule(
  'send-publication-followups',
  '30 3 * * 1-5',
  $$SELECT send_publication_followups();$$
);
