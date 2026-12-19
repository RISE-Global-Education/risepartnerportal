// A minimal Gmail REST client for one inbox. Reads headers only, never bodies.
//
// The refresh token (one per inbox, long-lived) is swapped for an access token
// (1 hour), cached and renewed early. A 401 renews it once and repeats the
// call; 429, rate limits and 5xx are retried with backoff. If Google refuses
// the refresh token itself (revoked, password changed), no retry can help:
// the error is `blocked`, and the inbox's leads wait for a new token.

import type { Mail } from "./sequence.ts";

export interface GmailCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export class GmailError extends Error {
  /**
   * blocked: the inbox cannot work right now (token, daily limit); not the lead's fault.
   * uncertain: a send timed out or Gmail failed mid-send, so the email may have gone out.
   */
  constructor(message: string, readonly blocked = false, readonly uncertain = false) {
    super(message);
  }
}

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const TRIES = 3;
const HEADERS = ["From", "Subject", "Message-ID", "Auto-Submitted", "X-Autoreply"]
  .map((h) => `metadataHeaders=${h}`)
  .join("&");

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const backoff = (attempt: number) => 1000 * 2 ** attempt + Math.random() * 500;

interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: { headers?: { name: string; value: string }[] };
}

function toMail(m: GmailMessage): Mail {
  const headers: Record<string, string> = {};
  for (const h of m.payload?.headers ?? []) headers[h.name.toLowerCase()] = h.value;
  return { id: m.id, ours: !!m.labelIds?.includes("SENT"), headers, date: new Date(Number(m.internalDate)) };
}

export class Gmail {
  private token = "";
  private tokenExpires = 0;

  constructor(private readonly inbox: string, private readonly credentials: GmailCredentials) {}

  private async accessToken(renew = false): Promise<string> {
    if (!renew && Date.now() < this.tokenExpires - 300_000) return this.token;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
        refresh_token: this.credentials.refreshToken,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status >= 500) throw new GmailError(`${this.inbox}: Google sign-in error ${res.status}`);
    if (!res.ok) throw new GmailError(`${this.inbox}'s Gmail access was refused (${data.error}). Issue a new refresh token.`, true);
    this.token = data.access_token;
    this.tokenExpires = Date.now() + data.expires_in * 1000;
    return this.token;
  }

  /**
   * One API call with retries. Sending passes `retryable = false`: after a
   * timeout or 5xx the email may have gone out, so it is never repeated (the
   * next run sees it in the thread instead).
   */
  private async call<T>(path: string, init: RequestInit = {}, retryable = true): Promise<T> {
    let renewed = false;
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${API}${path}`, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${await this.accessToken()}` },
        signal: AbortSignal.timeout(30_000),
      }).catch((err) => {
        throw new GmailError(`${this.inbox}: Gmail did not answer (${err})`, false, !retryable);
      });
      if (res.ok) return res.json();

      const error = (await res.json().catch(() => ({})))?.error;
      const reason: string = error?.errors?.[0]?.reason ?? "";
      if (res.status === 401 && !renewed) {
        renewed = true;
        await this.accessToken(true);
        continue;
      }
      const rateLimited = res.status === 429 || /ratelimitexceeded$/i.test(reason);
      if ((rateLimited || (retryable && res.status >= 500)) && attempt + 1 < TRIES) {
        await sleep(backoff(attempt));
        continue;
      }
      const blocked = res.status === 401 || reason === "dailyLimitExceeded" || reason === "quotaExceeded";
      throw new GmailError(
        `${this.inbox}: Gmail ${res.status} ${reason || error?.message || ""}`.trim(),
        blocked,
        !retryable && res.status >= 500
      );
    }
  }

  /** Sends a raw email (rawEmail's output), in `threadId` when given. Returns the thread. */
  async send(raw: string, threadId?: string): Promise<string> {
    const sent = await this.call<GmailMessage>(
      "/messages/send",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ raw, threadId }) },
      false
    );
    return sent.threadId;
  }

  async thread(threadId: string): Promise<Mail[]> {
    const thread = await this.call<{ messages?: GmailMessage[] }>(`/threads/${threadId}?format=metadata&${HEADERS}`);
    return (thread.messages ?? []).map(toMail);
  }

  /** Messages from `email` since `since` in any thread: a reply that started a new thread still counts. */
  async messagesFrom(email: string, since: Date): Promise<Mail[]> {
    const q = encodeURIComponent(`from:${email} after:${Math.floor(since.getTime() / 1000)}`);
    const list = await this.call<{ messages?: { id: string }[] }>(`/messages?maxResults=5&q=${q}`);
    return Promise.all(
      (list.messages ?? []).map(async (m) =>
        toMail(await this.call<GmailMessage>(`/messages/${m.id}?format=metadata&${HEADERS}`))
      )
    );
  }
}
