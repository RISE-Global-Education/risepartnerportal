import { beforeEach, describe, expect, it, vi } from "vitest";

// googleapis is replaced so the raw message that would be sent can be read back.
const send = vi.fn();
const get = vi.fn();
vi.mock("googleapis", () => ({
  google: {
    auth: { OAuth2: class { setCredentials() {} } },
    gmail: () => ({ users: { messages: { send, get } } }),
  },
}));

import { sendEmail } from "./gmail";

const config = { clientId: "c", clientSecret: "s", refreshToken: "r", from: "Muskaan <muskaan@riseresearch.com>" };

function lastRaw(): string {
  const raw = send.mock.calls.at(-1)![0].requestBody.raw as string;
  return Buffer.from(raw, "base64url").toString("utf8");
}

beforeEach(() => {
  vi.clearAllMocks();
  send.mockResolvedValue({ data: { id: "g1", threadId: "t1" } });
  get.mockResolvedValue({ data: { payload: { headers: [{ name: "Message-ID", value: "<abc@mail.gmail.com>" }] } } });
});

describe("sendEmail", () => {
  it("sends a plain ASCII body unchanged, as before", async () => {
    await sendEmail({ to: "a@b.org", subject: "Hi", body: "Hello there" }, config);
    const raw = lastRaw();
    expect(raw).toContain("To: a@b.org");
    expect(raw).not.toContain("Content-Transfer-Encoding");
    expect(raw.endsWith("\r\n\r\nHello there")).toBe(true);
  });

  it("sends a body with curly quotes as base64 that decodes back exactly", async () => {
    const body = "I’m thrilled to share this — it’s news.";
    await sendEmail({ to: "a@b.org", subject: "Hi", body }, config);
    const raw = lastRaw();
    expect(raw).toContain("Content-Transfer-Encoding: base64");
    const encoded = raw.split("\r\n\r\n")[1].replace(/\r\n/g, "");
    expect(Buffer.from(encoded, "base64").toString("utf8")).toBe(body);
  });

  it("puts a follow-up in its thread with In-Reply-To and References", async () => {
    await sendEmail({ to: "a@b.org", subject: "Re: Hi", body: "x", threadId: "t1", inReplyTo: "<m1@x>" }, config);
    expect(send.mock.calls[0][0].requestBody.threadId).toBe("t1");
    const raw = lastRaw();
    expect(raw).toContain("In-Reply-To: <m1@x>");
    expect(raw).toContain("References: <m1@x>");
  });

  it("returns the thread id and the Message-ID", async () => {
    expect(await sendEmail({ to: "a@b.org", subject: "Hi", body: "x" }, config)).toEqual({
      id: "g1", threadId: "t1", messageId: "<abc@mail.gmail.com>",
    });
  });

  it("still returns the thread id when the Message-ID cannot be read back (send-only token)", async () => {
    get.mockRejectedValue(new Error("insufficient scope"));
    expect(await sendEmail({ to: "a@b.org", subject: "Hi", body: "x" }, config)).toEqual({
      id: "g1", threadId: "t1", messageId: null,
    });
  });

  it("cannot be made to add recipients or headers through the subject or address", async () => {
    await sendEmail({ to: "a@b.org\r\nBcc: evil@x.com", subject: "Hi\r\nBcc: evil@x.com", body: "x" }, config);
    const headerBlock = lastRaw().split("\r\n\r\n")[0];
    expect(headerBlock.split("\r\n").filter((l) => /^Bcc:/i.test(l))).toEqual([]);
  });

  it("sends a formatted email as text plus HTML, each decoding back exactly", async () => {
    const body = "I’m Muskaan.\n\nRead it: https://j.org/p";
    const html = "<p>I’m <a href=\"https://j.org/p\">Muskaan</a></p>";
    await sendEmail({ to: "a@b.org", subject: "Hi", body, html }, config);
    const raw = lastRaw();
    const boundary = /boundary="([^"]+)"/.exec(raw)![1];
    expect(raw).toContain("Content-Type: multipart/alternative");
    const parts = raw.split(`--${boundary}`).slice(1, -1);
    expect(parts).toHaveLength(2);
    const decode = (part: string) =>
      Buffer.from(part.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8");
    expect(parts[0]).toContain("text/plain");
    expect(decode(parts[0])).toBe(body);
    expect(parts[1]).toContain("text/html");
    expect(decode(parts[1])).toBe(html);
    expect(raw.trimEnd().endsWith(`--${boundary}--`)).toBe(true);
  });
});
