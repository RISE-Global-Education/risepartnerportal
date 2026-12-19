import { randomBytes } from "node:crypto";
import { google, type gmail_v1 } from "googleapis";
import { cleanHeader, encodeHeader } from "./mime";

// One place the portal sends mail from. The sender is given its credentials, so
// two features can use two different Gmail accounts side by side without their
// environment variables colliding:
//
// - defaultGmailConfig(): the original setup, used by /api/send-email (mentor
//   contracts, MOUs). GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GMAIL_REFRESH_TOKEN
//   and GMAIL_FROM, exactly as before.
// - invoiceGmailConfig(): the counselor invoice emails. INVOICE_GMAIL_CLIENT_ID,
//   INVOICE_GMAIL_CLIENT_SECRET, INVOICE_GMAIL_REFRESH_TOKEN and INVOICE_GMAIL_FROM.
//
// A refresh token only works with the OAuth client that issued it, so each set
// must be kept together.

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  from: string;
}

interface GmailEnvNames {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  from: string;
}

function readConfig(names: GmailEnvNames): GmailConfig {
  const clientId = process.env[names.clientId];
  const clientSecret = process.env[names.clientSecret];
  const refreshToken = process.env[names.refreshToken];
  const from = process.env[names.from];
  if (!clientId || !clientSecret || !refreshToken || !from) {
    throw new Error(
      `Gmail is not configured: set ${names.clientId}, ${names.clientSecret}, ${names.refreshToken} and ${names.from}.`
    );
  }
  return { clientId, clientSecret, refreshToken, from };
}

export function defaultGmailConfig(): GmailConfig {
  return readConfig({
    clientId: "GOOGLE_CLIENT_ID",
    clientSecret: "GOOGLE_CLIENT_SECRET",
    refreshToken: "GMAIL_REFRESH_TOKEN",
    from: "GMAIL_FROM",
  });
}

export function invoiceGmailConfig(): GmailConfig {
  return readConfig({
    clientId: "INVOICE_GMAIL_CLIENT_ID",
    clientSecret: "INVOICE_GMAIL_CLIENT_SECRET",
    refreshToken: "INVOICE_GMAIL_REFRESH_TOKEN",
    from: "INVOICE_GMAIL_FROM",
  });
}

/**
 * The publication outreach mails, sent from the sender's own inbox: Nicki for
 * US, UK and Canada students, Muskaan for everyone else. One Google OAuth client
 * (OUTREACH_GMAIL_CLIENT_ID / _SECRET) serves both, and each sender has her own
 * refresh token and address (OUTREACH_<NAME>_REFRESH_TOKEN / _FROM). A refresh
 * token works only with the OAuth client that issued it, so keep them together.
 */
export function publicationGmailConfig(sender: "Nicki" | "Muskaan"): GmailConfig {
  const n = sender.toUpperCase();
  return readConfig({
    clientId: "OUTREACH_GMAIL_CLIENT_ID",
    clientSecret: "OUTREACH_GMAIL_CLIENT_SECRET",
    refreshToken: `OUTREACH_${n}_REFRESH_TOKEN`,
    from: `OUTREACH_${n}_FROM`,
  });
}

// One Gmail client per credential set, so the two features never share one.
const gmailClients = new Map<string, gmail_v1.Gmail>();

function getGmail(config: GmailConfig): gmail_v1.Gmail {
  const key = `${config.clientId}|${config.refreshToken}`;
  let gmail = gmailClients.get(key);
  if (!gmail) {
    const oauth2Client = new google.auth.OAuth2(
      config.clientId,
      config.clientSecret,
      "https://developers.google.com/oauthplayground"
    );
    oauth2Client.setCredentials({ refresh_token: config.refreshToken });
    gmail = google.gmail({ version: "v1", auth: oauth2Client });
    gmailClients.set(key, gmail);
  }
  return gmail;
}

export interface OutgoingEmail {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  /** An HTML version, sent with the text as a normal formatted email. */
  html?: string;
  /** Sends into an existing Gmail thread (a follow-up). */
  threadId?: string;
  /** The Message-ID header of the mail being replied to. */
  inReplyTo?: string;
}

export interface SentEmail {
  id: string | null;
  threadId: string | null;
  /** The sent mail's Message-ID header; null when it could not be read back. */
  messageId: string | null;
}

const base64Lines = (text: string) =>
  (Buffer.from(text, "utf8").toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");

function buildRawMessage(email: OutgoingEmail, from: string): string {
  const head = [
    `From: ${cleanHeader(from)}`,
    `To: ${cleanHeader(email.to)}`,
    email.cc ? `Cc: ${cleanHeader(email.cc)}` : null,
    email.bcc ? `Bcc: ${cleanHeader(email.bcc)}` : null,
    `Subject: ${encodeHeader(email.subject)}`,
    email.inReplyTo ? `In-Reply-To: ${cleanHeader(email.inReplyTo)}` : null,
    email.inReplyTo ? `References: ${cleanHeader(email.inReplyTo)}` : null,
    "MIME-Version: 1.0",
  ];

  let lines: (string | null)[];
  if (email.html) {
    // A formatted email: the text and the HTML version side by side, each base64
    // so any character is safe. Clients show the HTML (the last part) when they can.
    const boundary = `rise_${randomBytes(12).toString("hex")}`;
    lines = [
      ...head,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      base64Lines(email.body),
      `--${boundary}`,
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      base64Lines(email.html),
      `--${boundary}--`,
    ];
  } else {
    // Plain ASCII goes out exactly as before. A body with other characters (curly
    // quotes, accents) is sent as base64, the form every mail server accepts,
    // rather than as raw 8-bit text.
    const ascii = /^[\x00-\x7F]*$/.test(email.body);
    lines = [
      ...head,
      "Content-Type: text/plain; charset=UTF-8",
      ascii ? null : "Content-Transfer-Encoding: base64",
      "",
      ascii ? email.body : base64Lines(email.body),
    ];
  }

  return Buffer.from(lines.filter((line) => line !== null).join("\r\n")).toString("base64url");
}

export async function sendEmail(email: OutgoingEmail, config: GmailConfig): Promise<SentEmail> {
  const gmail = getGmail(config);
  const { data } = await gmail.users.messages.send({
    userId: "me",
    requestBody: {
      raw: buildRawMessage(email, config.from),
      ...(email.threadId ? { threadId: email.threadId } : {}),
    },
  });
  const id = data.id ?? null;

  // The Message-ID header is what a follow-up replies to. Reading it back needs
  // a read scope, so a token that can only send still sends: it just returns null.
  let messageId: string | null = null;
  if (id) {
    try {
      const sent = await gmail.users.messages.get({
        userId: "me",
        id,
        format: "metadata",
        metadataHeaders: ["Message-ID"],
      });
      messageId =
        sent.data.payload?.headers?.find((h) => h.name?.toLowerCase() === "message-id")?.value ??
        null;
    } catch {
      messageId = null;
    }
  }
  return { id, threadId: data.threadId ?? null, messageId };
}

export interface ThreadMessage {
  /** The From header, e.g. "Amna Khan <amna@school.org>". */
  from: string;
  /** The Subject header (a delivery-delay notice is told apart from a real bounce by it). */
  subject?: string;
  /** Gmail labels; a message this inbox sent carries SENT, one it received INBOX. */
  labelIds: string[];
}

/**
 * Every message in a Gmail thread, by sender. Needs a token with a read scope
 * (gmail.readonly or gmail.modify); with a send-only token this throws, and the
 * caller must treat that as "cannot tell", never as "no reply".
 */
export async function getThreadMessages(
  config: GmailConfig,
  threadId: string
): Promise<ThreadMessage[]> {
  const { data } = await getGmail(config).users.threads.get({
    userId: "me",
    id: threadId,
    format: "metadata",
    metadataHeaders: ["From", "Subject"],
  });
  return (data.messages ?? []).map((m) => ({
    from: m.payload?.headers?.find((h) => h.name?.toLowerCase() === "from")?.value ?? "",
    subject: m.payload?.headers?.find((h) => h.name?.toLowerCase() === "subject")?.value ?? "",
    labelIds: m.labelIds ?? [],
  }));
}
