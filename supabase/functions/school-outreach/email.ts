// The three outreach emails (the Partnerships team's wording) and the raw
// message Gmail sends. Pure (no Deno, no network), so Vitest covers it.

export type Assignee = "Nicki" | "Muskaan";

export interface Sender {
  name: string;
  title: string;
  calLink: string;
}

/** Who signs each inbox's emails. Null = not ready: that inbox's leads wait. */
export const SENDERS: Record<Assignee, Sender | null> = {
  Muskaan: { name: "Muskaan", title: "Partnerships Lead", calLink: "https://cal.com/muskaan-mir/riseresearch" },
  Nicki: null, // TODO: Nicki's title and calendar link
};

export interface Lead {
  studentName: string;
  grade: string;
  school: string;
  pocName: string;
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "Dr. Jane Doe" → "Jane"; "there" when no usable name was entered. */
export function firstName(pocName: string): string {
  const first = pocName.trim().replace(/^(dr|mr|mrs|ms|miss|mx|prof)\.?\s+/i, "").split(/\s+/)[0];
  return first && !first.includes("@") ? first : "there";
}

export function subject(school: string): string {
  return `Rise Research: Publication Opportunities for ${school.trim() || "Your"} Students`;
}

/** The HTML body of Email 1, 2 or 3. */
export function body(step: number, sender: Sender, lead: Lead): string {
  const student = escape(lead.studentName.trim());
  const grade = lead.grade.trim() ? ` in ${escape(lead.grade.trim())}` : "";
  const school = escape(lead.school.trim() || "your school");
  const cal = `<a href="${escape(sender.calLink)}">${escape(sender.calLink)}</a>`;

  const lines: Record<number, string[]> = {
    1: [
      `I hope you're doing well! I'm ${escape(sender.name)}, ${escape(sender.title)} at Rise Research.`,
      `I wanted to let you know that ${student}${grade} is currently working with us on an independent research project.`,
      "Rise Research is a 1-on-1 virtual research mentorship program for students in Grades 8–12, where they work with PhD mentors to publish original research in academic journals.",
      `We'd love to explore ways to extend these opportunities to more students at ${school}. We could also host a free workshop led by an Ivy League mentor for students and parents, covering how high schoolers can get started with research.`,
      `Would you be available for a brief conversation sometime this week or next? You can find a time here: ${cal}`,
      "I'd love to share more and discuss potential ways we could work together.",
    ],
    2: [
      `I wanted to follow up on my earlier email about exploring a potential collaboration with ${school}.`,
      `Given that ${student} is already working with us, we'd love to connect and discuss how we could extend similar research opportunities to other students at the school. We'd also be glad to arrange a free, Ivy League mentor-led workshop for your students and parents.`,
      `Would you have 15 minutes to connect? You can find a convenient time here: ${cal}`,
    ],
    3: [
      "Just bringing this to the top of your inbox in case my earlier emails got buried.",
      `We'd love to connect with you and explore how Rise Research could support students at ${school} through research mentorship opportunities and a free mentor-led workshop.`,
      `Would you be open to a brief conversation? Here's my calendar if you'd like to find a convenient time: ${cal}`,
      "Please feel free to suggest another time if that works better for you. I'd be happy to work around your schedule.",
    ],
  };
  if (!lines[step]) throw new Error(`There is no email ${step}.`);

  return [`Hi ${escape(firstName(lead.pocName))},`, ...lines[step], `Best,<br>${escape(sender.name)}`]
    .map((line) => `<p>${line}</p>`)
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
  return /^[\x20-\x7E]*$/.test(clean) ? clean : `=?UTF-8?B?${base64(clean)}?=`;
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
