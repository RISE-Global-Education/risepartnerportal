/**
 * The publication outreach emails sent to a student's school counselor.
 * Pure text, no server imports, so the popup can build the draft in the
 * browser and the route can use the same module.
 *
 * The draft is written with two small markers, so the mail can be formatted like the
 * team's doc: [words](https://link) makes those words a hyperlink, and **words** makes
 * them bold (see email-html.ts).
 *
 * Email 1 is sent from the portal popup. Emails 2 to 4 are the follow-ups, sent
 * in the same thread; the wording is the RISE team's own, from their docs.
 */

export type Sender = "Nicki" | "Muskaan";

/**
 * Links not known yet are left in the draft as these bracketed placeholders, and
 * sending is refused while any is still there (see hasPlaceholder). Fill the
 * constant in once the real link is known.
 */
export const NICKI_CAL_PLACEHOLDER = "[Nicki's calendar link]";
export const VIDEO_PLACEHOLDER = "[What is Rise Research? video link]";
export const BROCHURE_PLACEHOLDER = "[brochure link]";
const VIDEO_URL: string | null = "https://www.youtube.com/watch?v=pH7Ylr97NAU";

// The brochure: India and Pakistan have their own link, every other country the second.
const BROCHURE_INDIA_PAKISTAN = "https://tinyurl.com/riseresearchscholar";
const BROCHURE_REST = "https://tinyurl.com/riseresearchprogram";
const INDIA_PAKISTAN = new Set([
  "india", "republic of india", "bharat", "ind", "pakistan", "islamic republic of pakistan", "pak", "pk",
]);

/** The brochure link for a student's country (typed freely on the form, so spelling variants are matched). */
export function brochureForCountry(country: string | null | undefined): string {
  const c = (country ?? "").trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
  return INDIA_PAKISTAN.has(c) ? BROCHURE_INDIA_PAKISTAN : BROCHURE_REST;
}

const CAL_URL: Record<Sender, string> = {
  Muskaan: "https://cal.com/muskaan-mir/riseresearch",
  Nicki: "https://calendar.app.google/59QKZ7m6Qs32xhLX9",
};

const PLACEHOLDERS = [NICKI_CAL_PLACEHOLDER, VIDEO_PLACEHOLDER, BROCHURE_PLACEHOLDER];

/** True while the text still holds a link placeholder that must be replaced. */
export function hasPlaceholder(text: string): boolean {
  return PLACEHOLDERS.some((p) => text.includes(p));
}

const NICKI_COUNTRIES = new Set([
  "us", "u.s.", "usa", "u.s.a.", "u.s.a", "america", "united states", "united states of america",
  "uk", "u.k.", "united kingdom", "great britain", "britain", "england", "scotland", "wales",
  "northern ireland", "canada",
]);

/**
 * Who sends the outreach: US, UK and Canada students go out from Nicki, every
 * other country (and an empty one) from Muskaan. Countries are typed freely on
 * the submission form, so spelling variants are matched.
 */
export function senderForCountry(country: string | null | undefined): Sender {
  const c = (country ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (NICKI_COUNTRIES.has(c) || c.startsWith("united states")) return "Nicki";
  return "Muskaan";
}

export interface PublicationEmailInput {
  sender: Sender;
  studentName: string;
  /** The counselor's full name; only the first word is used. */
  counselorName: string | null;
  /** The published paper's link. */
  paperUrl: string;
  /** The student's country, which decides the brochure link in mail 3. */
  country?: string | null;
}

/** "Amna Husnain Khan" -> "Amna"; "there" when the name is missing. */
export function firstNameOr(name: string | null | undefined, fallback = "there"): string {
  const first = name?.trim().split(/\s+/)[0];
  return first || fallback;
}

export function buildEmail1(input: PublicationEmailInput): { subject: string; body: string } {
  const student = input.studentName.trim() || "your student";
  return {
    subject: `Your student ${student} just published a research paper`,
    body: `Hi ${firstNameOr(input.counselorName)},

I’m ${input.sender}, Partnerships Lead at [Rise Research](https://riseglobaleducation.com/). We help high school students publish original research papers through mentorship from 500+ PhD scholars across Harvard, MIT, Oxford, and Cambridge.

I’m thrilled to share that your student **${student}** recently published their paper with us. You can read it [here](${input.paperUrl}).

We’re currently accepting applications for the Winter Cohort. If any of your students are interested, they can book a consultation call with our team: https://riseglobaleducation.com/contact

We’d also love to host a **free workshop for your students** led by our Ivy League mentors on how to conduct and publish research.

**Would you be available for a brief conversation sometime this week or next?** You can find a time here: ${CAL_URL[input.sender]}

I'd love to share more and discuss potential ways we could work together.

Best,
${input.sender}`,
  };
}

export type EmailStep = 1 | 2 | 3 | 4;

/** Follow-ups reply in the first mail's thread, so they carry its subject. */
export function followUpSubject(firstSubject: string): string {
  return /^re:/i.test(firstSubject) ? firstSubject : `Re: ${firstSubject}`;
}

/** Email 2, 3 or 4. Email 1 is built by buildEmail1. */
export function buildFollowUp(
  step: 2 | 3 | 4,
  input: PublicationEmailInput
): { subject: string; body: string } {
  const hi = `Hi ${firstNameOr(input.counselorName)},`;
  const cal = CAL_URL[input.sender];
  const sign = `Best,\n${input.sender}`;
  const subject = followUpSubject(buildEmail1(input).subject);

  const bodies: Record<2 | 3 | 4, string> = {
    2: `${hi}

Just checking in to see if you had a chance to review my previous email.

Here’s a short introductory video with a quick overview of how our program works and the outcomes students can expect: [What is Rise Research?](${VIDEO_URL ?? VIDEO_PLACEHOLDER})

If this could be relevant for your students, **I would love to hop on a quick call sometime this week or next.**

You can find a convenient time here: ${cal}

${sign}`,
    3: `${hi}

Just wanted to check in in case my earlier emails got buried.

I’d still love to explore how we could support your students with meaningful research opportunities, particularly those looking to take a project all the way through to publication.

**Happy to work around your schedule if you’re open to a quick virtual meeting.** You can also book a time with me here if it’s easier: ${cal}

I've also shared our brochure below for your review: ${brochureForCountry(input.country)}

${sign}`,
    4: `${hi}

Thought I’d check in one last time in case a quick conversation would be useful.

We’re continuing to expand our partnerships, and I’d be happy to share more about how other schools are working with us to support students interested in research and publication.

If now isn’t the right time, I’d be happy to reconnect later in the year. Either way, appreciate your time.

${sign}`,
  };
  return { subject, body: bodies[step] };
}
