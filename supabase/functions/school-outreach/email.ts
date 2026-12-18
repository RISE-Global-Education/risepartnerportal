// The three outreach emails (the Partnerships team's wording), the checks on an
// edited copy, and the raw message Gmail sends. Pure (no Deno, no network, no
// imports): Vitest covers it, and the portal imports it so the review popup
// shows exactly what will be sent.

export type Assignee = "Nicki" | "Muskaan";

export interface Sender {
  name: string;
  title: string;
  calLink: string;
}

/** Who signs each inbox's emails. */
export const SENDERS: Record<Assignee, Sender> = {
  Muskaan: { name: "Muskaan", title: "Partnerships Lead", calLink: "https://cal.com/muskaan-mir/riseresearch" },
  Nicki: { name: "Nicki", title: "Partnerships Lead", calLink: "https://calendar.app.google/59QKZ7m6Qs32xhLX9" },
};

export interface Lead {
  studentName: string;
  grade: string;
  school: string;
  pocName: string;
}

/**
 * One lead's emails as plain text: a blank line starts a new paragraph. The
 * admin can edit all of it before Send; it is saved with the lead and cannot
 * be changed afterwards.
 */
export interface EmailContent {
  /** Email 1's subject. The follow-ups are "Re: " plus this, to stay in the thread. */
  subject: string;
  /** Emails 1, 2 and 3. */
  emails: [string, string, string];
  /** Business days from Email 1 to 2, and from Email 2 to 3. */
  gapDays: [number, number];
}

export const DEFAULT_GAP_DAYS: [number, number] = [3, 3];
export const CONTENT_LIMITS = { subject: 200, email: 5000, minGapDays: 1, maxGapDays: 30 } as const;

/** "Dr. Jane Doe" → "Jane"; "there" when no usable name was entered. */
export function firstName(pocName: string): string {
  const first = pocName.trim().replace(/^(dr|mr|mrs|ms|miss|mx|prof)\.?\s+/i, "").split(/\s+/)[0];
  return first && !first.includes("@") ? first : "there";
}

export function subject(school: string): string {
  return `Rise Research: Publication Opportunities for ${school.trim() || "Your"} Students`;
}

/** The base template filled in for one lead. */
export function defaultContent(sender: Sender, lead: Lead): EmailContent {
  const student = lead.studentName.trim();
  const grade = lead.grade.trim() ? ` in ${lead.grade.trim()}` : "";
  const school = lead.school.trim() || "your school";
  const cal = sender.calLink;

  const email = (...paragraphs: string[]) =>
    [`Hi ${firstName(lead.pocName)},`, ...paragraphs, `Best,\n${sender.name}`].join("\n\n");

  return {
    subject: subject(lead.school),
    emails: [
      email(
        `I hope you're doing well! I'm ${sender.name}, ${sender.title} at Rise Research.`,
        `I wanted to let you know that ${student}${grade} is currently working with us on an independent research project.`,
        "Rise Research is a 1-on-1 virtual research mentorship program for students in Grades 8–12, where they work with PhD mentors to publish original research in academic journals.",
        `We'd love to explore ways to extend these opportunities to more students at ${school}. We could also host a free workshop led by an Ivy League mentor for students and parents, covering how high schoolers can get started with research.`,
        `Would you be available for a brief conversation sometime this week or next? You can find a time here: ${cal}`,
        "I'd love to share more and discuss potential ways we could work together.",
      ),
      email(
        `I wanted to follow up on my earlier email about exploring a potential collaboration with ${school}.`,
        `Given that ${student} is already working with us, we'd love to connect and discuss how we could extend similar research opportunities to other students at the school. We'd also be glad to arrange a free, Ivy League mentor-led workshop for your students and parents.`,
        `Would you have 15 minutes to connect? You can find a convenient time here: ${cal}`,
      ),
      email(
        "Just bringing this to the top of your inbox in case my earlier emails got buried.",
        `We'd love to connect with you and explore how Rise Research could support students at ${school} through research mentorship opportunities and a free mentor-led workshop.`,
        `Would you be open to a brief conversation? Here's my calendar if you'd like to find a convenient time: ${cal}`,
        "Please feel free to suggest another time if that works better for you. I'd be happy to work around your schedule.",
      ),
    ],
    gapDays: [...DEFAULT_GAP_DAYS],
  };
}

/** Tidies an edited copy, or says what is wrong with it. */
export function parseContent(raw: unknown): { ok: true; value: EmailContent } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  const { subject, emails, gapDays } = (raw ?? {}) as Partial<Record<keyof EmailContent, unknown>>;

  const title = typeof subject === "string" ? subject.replace(/\s+/g, " ").trim() : "";
  if (!title) return bad("Add a subject.");
  if (title.length > CONTENT_LIMITS.subject) return bad(`The subject is over ${CONTENT_LIMITS.subject} characters.`);

  if (!Array.isArray(emails) || emails.length !== 3) return bad("All three emails are needed.");
  const texts = emails.map((text) => (typeof text === "string" ? text.replace(/\r\n?/g, "\n").trim() : ""));
  for (const [i, text] of texts.entries()) {
    if (!text) return bad(`Email ${i + 1} is empty.`);
    if (text.length > CONTENT_LIMITS.email) return bad(`Email ${i + 1} is over ${CONTENT_LIMITS.email} characters.`);
  }

  const { minGapDays: min, maxGapDays: max } = CONTENT_LIMITS;
  const isGap = (days: unknown) => Number.isInteger(days) && (days as number) >= min && (days as number) <= max;
  if (!Array.isArray(gapDays) || gapDays.length !== 2 || !gapDays.every(isGap)) {
    return bad(`The days between emails must be whole numbers from ${min} to ${max}.`);
  }

  return {
    ok: true,
    value: { subject: title, emails: texts as EmailContent["emails"], gapDays: [gapDays[0], gapDays[1]] },
  };
}

// --------------------------------------------------------------------- HTML

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A web address, without any punctuation that ends the sentence around it. */
const URL_PATTERN = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'])/g;

/** Escapes the text and turns web addresses into links. */
function inline(text: string): string {
  return text
    .split(URL_PATTERN) // the odd parts are the addresses
    .map((part, i) => (i % 2 ? `<a href="${escape(part)}">${escape(part)}</a>` : escape(part)))
    .join("");
}

/** The HTML body of an email written as plain text. */
export function toHtml(text: string): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => `<p>${inline(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

// ---------------------------------------------------------------- raw email

function base64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** No line breaks in a header (no injected headers); non-ASCII as RFC 2047. */
function header(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ").trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  // An encoded word may be 75 characters at most, so long text becomes several,
  // split between characters and folded onto continuation lines.
  const chunks = [""];
  for (const char of clean) {
    const next = chunks[chunks.length - 1] + char;
    if (new TextEncoder().encode(next).length > 45) chunks.push(char);
    else chunks[chunks.length - 1] = next;
  }
  return chunks.map((chunk) => `=?UTF-8?B?${base64(chunk)}?=`).join("\r\n ");
}

export interface RawEmail {
  from: string;
  to: string;
  subject: string;
  html: string;
  /** For a follow-up: the Message-IDs it answers, so it threads everywhere. */
  inReplyTo?: string | null;
  references?: string[];
}

/** The base64url message Gmail's messages.send takes as `raw`. */
export function rawEmail(email: RawEmail): string {
  const lines = [
    `From: ${header(email.from)}`,
    `To: ${header(email.to)}`,
    `Subject: ${header(email.subject)}`,
    email.inReplyTo ? `In-Reply-To: ${header(email.inReplyTo)}` : null,
    email.references?.length ? `References: ${header(email.references.join(" "))}` : null,
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64(email.html).replace(/.{1,76}/g, "$&\r\n"),
  ];
  const message = lines.filter((line) => line !== null).join("\r\n");
  return base64(message).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
