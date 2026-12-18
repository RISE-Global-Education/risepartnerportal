import { describe, expect, it } from "vitest";
import { addBusinessDays, decide, type Mail } from "./sequence.ts";

// 10:00 IST on a December 2026 date (14th = Monday).
const ist = (day: number) => new Date(`2026-12-${String(day).padStart(2, "0")}T10:00:00+05:30`);

const ours = (day: number, id = `m${day}`): Mail => ({
  id,
  ours: true,
  headers: { from: "Muskaan <m@rise.com>", "message-id": `<${id}@mail>` },
  date: ist(day),
});
const theirs = (day: number, headers: Record<string, string> = {}): Mail => ({
  id: `r${day}`,
  ours: false,
  headers: { from: "Jane <jane@school.edu>", subject: "Re: Rise Research", ...headers },
  date: ist(day),
});

describe("addBusinessDays", () => {
  it("skips weekends, keeping the time of day", () => {
    expect(addBusinessDays(ist(14), 3)).toEqual(ist(17)); // Mon → Thu
    expect(addBusinessDays(ist(16), 3)).toEqual(ist(21)); // Wed → Mon
    expect(addBusinessDays(ist(18), 3)).toEqual(ist(23)); // Fri → Wed
    expect(addBusinessDays(ist(19), 3)).toEqual(ist(23)); // Sat → Wed
  });

  it("judges the weekend in IST, not UTC", () => {
    // 01:00 IST Saturday is still Friday in UTC.
    expect(addBusinessDays(new Date("2026-12-19T01:00:00+05:30"), 1)).toEqual(new Date("2026-12-21T01:00:00+05:30"));
  });
});

describe("decide", () => {
  it("sends Email 2 three business days after Email 1, threaded", () => {
    expect(decide([ours(14)], ist(17))).toEqual({
      action: "send",
      step: 2,
      inReplyTo: "<m14@mail>",
      references: ["<m14@mail>"],
    });
  });

  it("waits until then, checking daily", () => {
    expect(decide([ours(14)], ist(15))).toEqual({ action: "wait", step: 1, nextSendAt: ist(17), checkAt: ist(16) });
  });

  it("follows the lead's own gaps", () => {
    expect(decide([ours(14)], ist(17), [5, 1])).toMatchObject({ action: "wait", nextSendAt: ist(21) });
    expect(decide([ours(14)], ist(15), [1, 3])).toMatchObject({ action: "send", step: 2 });
    expect(decide([ours(14), ours(17)], ist(18), [3, 1])).toMatchObject({ action: "send", step: 3 });
  });

  it("counts the emails from the thread, so a send that was not saved is not repeated", () => {
    expect(decide([ours(14), ours(17)], ist(17))).toMatchObject({ action: "wait", step: 2, nextSendAt: ist(22) });
    expect(decide([ours(14), ours(17)], ist(22))).toMatchObject({ action: "send", step: 3, references: ["<m14@mail>", "<m17@mail>"] });
  });

  it("stops on a reply", () => {
    expect(decide([ours(14), theirs(15)], ist(17))).toEqual({ action: "finish", status: "Replied", at: ist(15) });
  });

  it("ignores out-of-office replies", () => {
    const autos = [
      theirs(15, { subject: "Automatic reply: Rise Research" }),
      theirs(15, { subject: "Out of Office until Jan 5" }),
      theirs(15, { "auto-submitted": "auto-replied" }),
      theirs(15, { "x-autoreply": "yes" }),
    ];
    expect(decide([ours(14), ...autos], ist(17)).action).toBe("send");
    expect(decide([ours(14), theirs(15, { "auto-submitted": "no" })], ist(17)).action).toBe("finish");
  });

  it("reports a bounce, unless someone also replied", () => {
    const bounce = theirs(14, { from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>" });
    expect(decide([ours(14), bounce], ist(15))).toMatchObject({ status: "Bounced" });
    const autoBounce = theirs(14, { from: "mailer-daemon@googlemail.com", "auto-submitted": "auto-replied" });
    expect(decide([ours(14), autoBounce], ist(15))).toMatchObject({ status: "Bounced" });
    expect(decide([ours(14), bounce, theirs(16)], ist(17))).toMatchObject({ status: "Replied" });
  });

  it("completes 14 days after Email 3 with no reply", () => {
    const three = [ours(1), ours(4), ours(9)];
    expect(decide(three, ist(22))).toMatchObject({ action: "wait", step: 3, nextSendAt: null });
    expect(decide(three, ist(23))).toMatchObject({ action: "finish", status: "Completed" });
  });
});
