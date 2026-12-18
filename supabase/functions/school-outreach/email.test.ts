import { describe, expect, it } from "vitest";
import {
  defaultContent,
  firstName,
  parseContent,
  rawEmail,
  SENDERS,
  subject,
  toHtml,
  type Sender,
} from "./email.ts";

const sender: Sender = { name: "Muskaan", title: "Partnerships Lead", calLink: "https://cal.com/x/y" };
const lead = { studentName: "Aarav Sharma", grade: "Grade 11", school: "Delhi Public School", pocName: "Dr. Jane Doe" };

const decode = (raw: string) => Buffer.from(raw, "base64url").toString("utf8");

describe("firstName", () => {
  it("drops a title, falls back to 'there'", () => {
    expect(firstName("Dr. Jane Doe")).toBe("Jane");
    expect(firstName("Rahul")).toBe("Rahul");
    expect(firstName(" ")).toBe("there");
    expect(firstName("jane@school.edu")).toBe("there");
  });
});

describe("subject", () => {
  it("names the school, or says Your", () => {
    expect(subject("Delhi Public School")).toBe("Rise Research: Publication Opportunities for Delhi Public School Students");
    expect(subject("")).toBe("Rise Research: Publication Opportunities for Your Students");
  });
});

const html = (step: number, over: Partial<typeof lead> = {}) =>
  toHtml(defaultContent(sender, { ...lead, ...over }).emails[step - 1]);

describe("defaultContent", () => {
  it("fills Email 1", () => {
    const email = html(1);
    expect(email).toContain("<p>Hi Jane,</p>");
    expect(email).toContain("I'm Muskaan, Partnerships Lead at Rise Research.");
    expect(email).toContain("Aarav Sharma in Grade 11 is currently working");
    expect(email).toContain('<a href="https://cal.com/x/y">https://cal.com/x/y</a>');
    expect(email).toContain("<p>Best,<br>Muskaan</p>");
  });

  it("reads naturally with blanks", () => {
    const email = html(1, { grade: "", school: "", pocName: "" });
    expect(email).toContain("Hi there,");
    expect(email).toContain("Aarav Sharma is currently working");
    expect(email).toContain("more students at your school.");
  });

  it("has the subject, three emails and three-day gaps", () => {
    const content = defaultContent(sender, lead);
    expect(content.subject).toBe(subject(lead.school));
    expect(content.gapDays).toEqual([3, 3]);
    expect(html(2)).toContain("I wanted to follow up");
    expect(html(3)).toContain("Just bringing this to the top of your inbox");
  });

  it("signs each inbox with its own calendar link", () => {
    expect(defaultContent(SENDERS.Nicki, lead).emails[0]).toContain("https://calendar.app.google/59QKZ7m6Qs32xhLX9");
    expect(defaultContent(SENDERS.Muskaan, lead).emails[0]).toContain("https://cal.com/muskaan-mir/riseresearch");
  });
});

describe("toHtml", () => {
  it("escapes whatever was typed or came from the database", () => {
    const email = toHtml('<script>x</script> A & "B"');
    expect(email).toBe("<p>&lt;script&gt;x&lt;/script&gt; A &amp; &quot;B&quot;</p>");
  });

  it("splits paragraphs on blank lines and keeps single line breaks", () => {
    expect(toHtml("a\nb\n\n\nc")).toBe("<p>a<br>b</p>\n<p>c</p>");
  });

  it("links addresses without the punctuation around them", () => {
    expect(toHtml("See (https://x.com/a?b=1&c=2).")).toBe(
      '<p>See (<a href="https://x.com/a?b=1&amp;c=2">https://x.com/a?b=1&amp;c=2</a>).</p>'
    );
  });
});

describe("parseContent", () => {
  const good = defaultContent(sender, lead);

  it("accepts the base template and tidies an edit", () => {
    expect(parseContent(good)).toEqual({ ok: true, value: good });
    const parsed = parseContent({ ...good, subject: "  Hello\r\n there ", emails: ["a\r\nb ", "c", "d"] });
    expect(parsed).toMatchObject({ ok: true, value: { subject: "Hello there", emails: ["a\nb", "c", "d"] } });
  });

  it("refuses anything empty, too long or out of range", () => {
    const bad = [
      null,
      { ...good, subject: " " },
      { ...good, subject: "x".repeat(201) },
      { ...good, emails: ["a", "b"] },
      { ...good, emails: ["a", " ", "c"] },
      { ...good, emails: ["a", "b", "x".repeat(5001)] },
      { ...good, gapDays: [0, 3] },
      { ...good, gapDays: [3, 31] },
      { ...good, gapDays: [3, 1.5] },
      { ...good, gapDays: ["3", 3] },
    ];
    for (const value of bad) expect(parseContent(value).ok).toBe(false);
  });
});

describe("rawEmail", () => {
  it("builds a threaded, UTF-8 safe message", () => {
    const message = decode(
      rawEmail({
        from: "Muskaan <m@rise.com>",
        to: "jane@school.edu",
        subject: "Re: Zürich School",
        html: "<p>Grades 8–12</p>",
        inReplyTo: "<a@mail>",
        references: ["<a@mail>"],
      })
    );
    expect(message).toContain("To: jane@school.edu\r\n");
    expect(message).toContain("Subject: =?UTF-8?B?");
    expect(message).toContain("In-Reply-To: <a@mail>\r\n");
    const html = message.split("\r\n\r\n")[1].replace(/\r\n/g, "");
    expect(Buffer.from(html, "base64").toString("utf8")).toBe("<p>Grades 8–12</p>");
  });

  it("splits a long non-ASCII subject into short encoded words", () => {
    const subject = "Zürich 研究 ".repeat(15).trim();
    const header = decode(rawEmail({ from: "a@b.c", to: "x@y.z", subject, html: "" }))
      .split("\r\nMIME-Version")[0]
      .split("Subject: ")[1];
    const words = header.split("\r\n ");
    expect(words.length).toBeGreaterThan(1);
    expect(words.every((word) => word.length <= 75)).toBe(true);
    expect(words.map((word) => Buffer.from(word.slice(10, -2), "base64").toString("utf8")).join("")).toBe(subject);
  });

  it("does not let a value inject a header", () => {
    expect(decode(rawEmail({ from: "a@b.c", to: "x@y.z\r\nBcc: evil@x.y", subject: "s", html: "" }))).not.toContain("\r\nBcc:");
  });
});
