// Calls the school-outreach Edge Function to send Email 1 while the admin
// waits. The function sends it from the assignee's Gmail and saves the thread;
// pg_cron then sends Emails 2 and 3 (it never sends Email 1). Server-only.
//
// Env vars, both required for Send:
//   SCHOOL_OUTREACH_FUNCTION_URL     https://<project-ref>.supabase.co/functions/v1/Portal-school-outreach
//   SCHOOL_OUTREACH_FUNCTION_SECRET  the function's OUTREACH_FUNCTION_SECRET

// Token refresh plus one send is at most about a minute on Gmail's worst day.
const TIMEOUT_MS = 55_000;

export type FirstEmailResult =
  /** Email 1 went out. */
  | { status: "sent" }
  /** Nothing went out. The function deleted the row, so Send can be tried again. */
  | { status: "not_sent"; error: string }
  /** No clear answer: it may have gone out, or the function never got the request. */
  | { status: "unknown"; error: string };

function functionConfig(): { url: string; secret: string } | null {
  const url = process.env.SCHOOL_OUTREACH_FUNCTION_URL?.trim();
  const secret = process.env.SCHOOL_OUTREACH_FUNCTION_SECRET?.trim();
  return url && secret ? { url, secret } : null;
}

export function isOutreachFunctionConfigured(): boolean {
  return functionConfig() !== null;
}

export async function sendFirstEmail(programId: string): Promise<FirstEmailResult> {
  const config = functionConfig();
  if (!config) return { status: "not_sent", error: "Sending is not set up yet." };
  try {
    const res = await fetch(config.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-outreach-secret": config.secret },
      body: JSON.stringify({ programId }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => null)) as Partial<FirstEmailResult> | null;
    if (data?.status === "sent") return { status: "sent" };
    const error = (data && "error" in data && typeof data.error === "string" && data.error) || `Edge Function returned ${res.status}`;
    if (data?.status === "not_sent") return { status: "not_sent", error };
    return { status: "unknown", error };
  } catch (err) {
    console.warn("[School outreach] Edge Function call failed:", err);
    return { status: "unknown", error: "Could not reach the email service." };
  }
}
