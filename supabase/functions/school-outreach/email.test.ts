import { describe, expect, it } from "vitest";
import { body, firstName, rawEmail, subject, type Sender } from "./email.ts";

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

describe("body", () => {
  it("fills Email 1", () => {
    const html = body(1, sender, lead);
    expect(html).toContain("<p>Hi Jane,</p>");
    expect(html).toContain("I'm Muskaan, Partnerships Lead at Rise Research.");
    expect(html).toContain("Aarav Sharma in Grade 11 is currently working");
    expect(html).toContain('<a href="https://cal.com/x/y">');
    expect(html).toContain("Best,<br>Muskaan");
  });

  it("reads naturally with blanks", () => {
    const html = body(1, sender, { ...lead, grade: "", school: "", pocName: "" });
    expect(html).toContain("Hi there,");
    expect(html).toContain("Aarav Sharma is currently working");
    expect(html).toContain("more students at your school.");
  });

  it("escapes values from the database", () => {
    const html = body(2, sender, { ...lead, studentName: "<b>x</b>", school: "A & B" });
    expect(html).not.toContain("<b>x");
    expect(html).toContain("collaboration with A &amp; B.");
  });

  it("has exactly three emails", () => {
    expect(body(2, sender, lead)).toContain("I wanted to follow up");
    expect(body(3, sender, lead)).toContain("Just bringing this to the top of your inbox");
    expect(() => body(4, sender, lead)).toThrow();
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

  it("does not let a value inject a header", () => {
    expect(decode(rawEmail({ from: "a@b.c", to: "x@y.z\r\nBcc: evil@x.y", subject: "s", html: "" }))).not.toContain("\r\nBcc:");
  });
});
