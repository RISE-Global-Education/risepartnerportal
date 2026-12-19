import { describe, expect, it } from "vitest";
import { markersToPlain, textToHtml } from "./email-html";

describe("textToHtml", () => {
  it("makes one paragraph per blank-line-separated block, in a full-width sans-serif font", () => {
    const html = textToHtml("Hi Amna,\n\nSecond paragraph.\n\nBest,\nMuskaan");
    expect(html.match(/<p /g)).toHaveLength(3);
    expect(html).toContain("font-family:Arial");
    expect(html).not.toMatch(/max-width|width:\s*\d/);
  });
  it("keeps single line breaks inside a paragraph (the signature)", () => {
    expect(textToHtml("Best,\nMuskaan")).toContain("Best,<br>Muskaan");
  });
  it("turns links into clickable links, leaving a closing full stop outside", () => {
    const html = textToHtml("Read it here: https://journal.org/a?x=1&y=2.");
    expect(html).toContain('<a href="https://journal.org/a?x=1&amp;y=2"');
    expect(html).toContain("</a>.");
  });
  it("escapes HTML so nothing typed in the message becomes markup", () => {
    const html = textToHtml('<script>alert(1)</script> & "quotes"');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&amp;");
  });
  it("keeps curly quotes as they are", () => {
    expect(textToHtml("I’m thrilled")).toContain("I’m thrilled");
  });
  it("keeps a closing quote out of the link", () => {
    const html = textToHtml('See "https://j.org/p" now');
    expect(html).toContain('href="https://j.org/p"');
    expect(html).not.toContain("&quot;\"");
  });
  it("turns [words](url) into a hyperlink on those words, not the full link", () => {
    const html = textToHtml("You can read it [here](https://j.org/p?a=1&b=2).");
    expect(html).toContain('<a href="https://j.org/p?a=1&amp;b=2" style="color:#1a56db">here</a>.');
    expect(html).not.toContain(">https://j.org");
  });
  it("makes **words** bold", () => {
    expect(textToHtml("This is **important** news")).toContain("This is <strong>important</strong> news");
  });
  it("allows bold inside a hyperlink", () => {
    expect(textToHtml("[**Rise** video](https://y.com/v)")).toContain(">" + "<strong>Rise</strong> video</a>");
  });
  it("does not let a link marker point anywhere but http(s)", () => {
    const html = textToHtml("[click](javascript:alert(1))");
    expect(html).not.toContain("<a ");
  });
  it("escapes the words of a link", () => {
    expect(textToHtml("[<b>x</b>](https://a.org)")).toContain("&lt;b&gt;x&lt;/b&gt;</a>");
  });
});

describe("markersToPlain", () => {
  it("writes a hyperlink as words followed by the link, and drops the bold marks", () => {
    expect(markersToPlain("Read it [here](https://j.org/p). This is **bold**.")).toBe(
      "Read it here (https://j.org/p). This is bold."
    );
  });
  it("leaves ordinary text untouched", () => {
    expect(markersToPlain("Hi there,\n\nBest,\nMuskaan")).toBe("Hi there,\n\nBest,\nMuskaan");
  });
});
