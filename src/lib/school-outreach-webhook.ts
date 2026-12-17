import type { OutreachWebhookPayload } from "./school-outreach-rules";

// The Make scenario that sends the school counselor email sequence from the
// assignee's inbox. Make reports progress back by POSTing to callbackUrl with
// the x-outreach-secret header. Server-only.
//
// Env vars, none with defaults (sending stays off until all are set):
//   SCHOOL_OUTREACH_WEBHOOK_URL      the Make webhook
//   SCHOOL_OUTREACH_CALLBACK_SECRET  the header value Make sends on callback
//   NEXT_PUBLIC_BASE_URL             the portal's address, for callbackUrl

const WEBHOOK_TIMEOUT_MS = 15_000;

export const OUTREACH_SECRET_HEADER = "x-outreach-secret";

export interface OutreachWebhookConfig {
  webhookUrl: string;
  callbackUrl: string;
}

/** The webhook settings, or null when sending is not configured. */
export function getOutreachWebhookConfig(): OutreachWebhookConfig | null {
  const webhookUrl = process.env.SCHOOL_OUTREACH_WEBHOOK_URL?.trim();
  const secret = process.env.SCHOOL_OUTREACH_CALLBACK_SECRET?.trim();
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  // Without a callback secret Make could never report status, so the lead
  // would sit at Pending forever: treat that as not configured too.
  if (!webhookUrl || !secret || !baseUrl) return null;
  return { webhookUrl, callbackUrl: `${baseUrl}/api/school-outreach/status` };
}

/** Posts the lead to Make. Resolves true only if Make accepted it (2xx). */
export async function postOutreachWebhook(
  webhookUrl: string,
  payload: OutreachWebhookPayload
): Promise<boolean> {
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    if (!res.ok) console.error(`[School outreach] Make webhook returned ${res.status}`);
    return res.ok;
  } catch (err) {
    console.error("[School outreach] Make webhook failed:", err);
    return false;
  }
}
