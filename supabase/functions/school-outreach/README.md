# school-outreach Edge Function

Sends the School Counselor Outreach emails from Nicki's or Muskaan's Gmail.
There are three emails, three business days apart by default, and the sequence stops when the counselor replies.

At Send, the portal shows all three emails for the admin to edit (text with bold, italic, underline, lists and links, the subject and the days between them). Only that formatting is ever sent (`cleanHtml` in `email.ts`). The approved copy is saved in `school_counselor_outreach.email_content` and cannot be changed afterwards. The base template never changes.

| File | What |
|---|---|
| `index.ts` | Entry point, database, the loop over due leads (Deno) |
| `gmail.ts` | Gmail REST client: token refresh, retries, send, read thread |
| `sequence.ts` | Business days, reply detection, what to do next (tested) |
| `email.ts` | Base template, sender signatures, checks on an edited copy, raw message (tested). The portal imports it too |

**How it works:**

- **Email 1 (portal):** Send inserts a row in `school_counselor_outreach` and calls this function with `{ programId }`. The function sends Email 1 while the admin waits and answers `sent`, `not_sent` (the row is deleted, so Send can be tried again) or `unknown` (it may have gone out; the lead is marked Failed with a note to check the Sent folder).
- **Emails 2 and 3 (pg_cron):** every 15 minutes pg_cron calls it with `{}`. It never sends Email 1, and only looks at leads that already have a thread. For each due lead it reads the thread (headers only):
  - The counselor replied: **Replied**, and nothing more is sent.
  - It bounced: **Bounced**.
  - The next email is due: send it in the same thread.
  - 14 days after Email 3 with no reply: **Completed**.

The thread is the record of what was sent. If a run dies after sending, the next run counts the email in the thread instead of sending it again.

## Deploy

```bash
supabase link --project-ref <lms-project-ref>
supabase secrets set \
  OUTREACH_FUNCTION_SECRET=<long random string> \
  OUTREACH_GMAIL_CLIENT_ID=<client id> OUTREACH_GMAIL_CLIENT_SECRET=<client secret> \
  OUTREACH_NICKI_REFRESH_TOKEN=<token> OUTREACH_NICKI_FROM="Nicki <nicki@riseresearch.com>" \
  OUTREACH_MUSKAAN_REFRESH_TOKEN=<token> OUTREACH_MUSKAAN_FROM="Muskaan <muskaan@riseresearch.com>"
supabase functions deploy school-outreach --no-verify-jwt   # checks its own secret header
```

The function is deployed in Supabase as **`Portal-school-outreach`**, so its URL is `https://<project-ref>.supabase.co/functions/v1/Portal-school-outreach`. The CLI takes the function name from the folder, so to redeploy under that name, deploy from the dashboard or copy this folder to `supabase/functions/Portal-school-outreach` first.

Then create the two vault secrets (`school_outreach_function_url`, `school_outreach_function_secret`) and run `scripts/school-outreach-sequence.sql`. On the portal, set `SCHOOL_OUTREACH_FUNCTION_URL` and `SCHOOL_OUTREACH_FUNCTION_SECRET`.

When upgrading a live setup to editable emails, the order matters:

1. Run `scripts/school-outreach-email-content.sql`.
2. Deploy this function. An older function ignores the admin's edits.
3. Deploy the portal.

## Failures

- **Inbox problem** (Gmail not set up, token refused, daily limit): the lead waits an hour, and no attempt is counted.
- **Anything else:** retried after 1 hour, then 2 hours. The lead is **Failed** after 3 tries. `last_error` shows in the portal.
- **Send timeout:** a send is never retried after a timeout, because it may have gone out. The next run sees it in the thread.
