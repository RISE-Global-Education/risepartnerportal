import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Gmail and the database are replaced, so what the route decides is checked
// without sending anything.
const sendEmail = vi.fn();
const publicationGmailConfig = vi.fn();
vi.mock("@/lib/gmail", () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
  publicationGmailConfig: (...a: unknown[]) => publicationGmailConfig(...a),
}));
const getPublication = vi.fn();
vi.mock("@/lib/publications", () => ({ getPublication: (...a: unknown[]) => getPublication(...a) }));
const isUnsubscribed = vi.fn();
const hasBounced = vi.fn();
const reserveOutreach = vi.fn();
const activateOutreach = vi.fn();
const releaseReservation = vi.fn();
const noteSentWithoutThread = vi.fn();
vi.mock("@/lib/publication-outreach", () => ({
  isUnsubscribed: (...a: unknown[]) => isUnsubscribed(...a),
  hasBounced: (...a: unknown[]) => hasBounced(...a),
  reserveOutreach: (...a: unknown[]) => reserveOutreach(...a),
  activateOutreach: (...a: unknown[]) => activateOutreach(...a),
  releaseReservation: (...a: unknown[]) => releaseReservation(...a),
  noteSentWithoutThread: (...a: unknown[]) => noteSentWithoutThread(...a),
}));

import { POST } from "./route";

const ID = "cf6f53a9-cab5-47cd-976d-20907c11eb65";
const pub = {
  id: ID, studentName: "Ashwin Rao", topic: null, journal: null, url: "https://journal.org/p",
  status: "Paper Published", country: "India", sender: "Muskaan",
  counselorName: "Amna Khan", counselorEmail: "amna@school.org",
};

// Mails 2 to 4 with every link filled in (the standard mail 3 still has a brochure placeholder).
const FOLLOW_UPS = { "2": "Second mail", "3": "Third mail", "4": "Fourth mail" };

function call(opts: { cookie?: string; body?: Record<string, unknown> | string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.cookie !== "none") headers.cookie = opts.cookie ?? "ceo_auth=1";
  const req = new NextRequest(`http://localhost/api/publications/${ID}/mail`, {
    method: "POST",
    headers,
    body:
      typeof opts.body === "string"
        ? opts.body
        : JSON.stringify(opts.body ?? { subject: "Hello", body: "Hi there", followUps: FOLLOW_UPS }),
  });
  return POST(req, { params: Promise.resolve({ id: ID }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  process.env.PUBLICATION_EMAILS_ENABLED = "true";
  delete process.env.PUBLICATION_EMAIL_TEST_TO;
  delete process.env.PUBLICATION_FOLLOWUP_DELAY;
  getPublication.mockResolvedValue(pub);
  isUnsubscribed.mockResolvedValue(false);
  hasBounced.mockResolvedValue(false);
  // One reservation per paper, like the database's unique paper_id.
  const taken = new Set<string>();
  reserveOutreach.mockImplementation(async (r: { paperId: string }) => {
    if (taken.has(r.paperId)) return false;
    taken.add(r.paperId);
    return true;
  });
  releaseReservation.mockImplementation(async (paperId: string) => void taken.delete(paperId));
  noteSentWithoutThread.mockResolvedValue(undefined);
  publicationGmailConfig.mockReturnValue({ from: "x" });
  sendEmail.mockResolvedValue({ id: "g1", threadId: "t1", messageId: "<m1@x>" });
  activateOutreach.mockResolvedValue({ status: "Active", step: 1, nextSendAt: "2027-01-07T00:00:00Z", stoppedReason: null, isTest: false });
});

describe("POST /api/publications/[id]/mail", () => {
  it("saves all four mails as written, with the reservation, before anything is sent", async () => {
    const res = await call({ body: { subject: "Hello", body: "Edited one", followUps: { "2": "Edited two", "3": "Edited three", "4": "Edited four" } } });
    expect(res.status).toBe(200);
    expect(reserveOutreach.mock.calls[0][0].mailBodies).toEqual({
      "1": "Edited one", "2": "Edited two", "3": "Edited three", "4": "Edited four",
    });
  });

  it("falls back to the standard wording for a follow-up that was not sent in the request", async () => {
    process.env.PUBLICATION_EMAIL_TEST_TO = "rahul1@riseresearch.com";
    await call({ body: { subject: "Hello", body: "One" } });
    const saved = reserveOutreach.mock.calls[0][0].mailBodies;
    expect(saved["2"]).toContain("Just checking in");
    expect(saved["4"]).toContain("one last time");
  });

  it("refuses a real send when a later mail still holds a link placeholder, before sending mail 1", async () => {
    const res = await call({ body: { subject: "Hello", body: "One", followUps: { "2": "Two", "3": "see [brochure link]", "4": "Four" } } });
    expect(res.status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(reserveOutreach).not.toHaveBeenCalled();
  });

  it("refuses an empty follow-up", async () => {
    const res = await call({ body: { subject: "Hello", body: "One", followUps: { "2": " ", "3": "T", "4": "F" } } });
    expect(res.status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("refuses a caller with no login cookie", async () => {
    expect((await call({ cookie: "none" })).status).toBe(403);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends nothing while switched off", async () => {
    process.env.PUBLICATION_EMAILS_ENABLED = "false";
    expect((await call()).status).toBe(503);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends only to the counselor stored for the paper, ignoring any address in the request", async () => {
    const res = await call({ body: { subject: "S", body: "B", followUps: FOLLOW_UPS, to: "attacker@evil.com", cc: "x@y.com" } });
    expect(res.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("amna@school.org");
    expect(mail.html).toContain("<p ");
    expect(mail.cc).toBeUndefined();
    expect(mail.bcc).toBeUndefined();
    expect(mail.subject).toBe("S");
    expect(publicationGmailConfig).toHaveBeenCalledWith("Muskaan");
  });

  it("uses the sender inbox that the paper's country decides", async () => {
    getPublication.mockResolvedValue({ ...pub, country: "USA", sender: "Nicki" });
    await call();
    expect(publicationGmailConfig).toHaveBeenCalledWith("Nicki");
  });

  it("does not mail a paper that is not Paper Published", async () => {
    getPublication.mockResolvedValue({ ...pub, status: "Paper Accepted" });
    expect((await call()).status).toBe(422);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("does not mail when the paper has no counselor email", async () => {
    getPublication.mockResolvedValue({ ...pub, counselorEmail: null });
    expect((await call()).status).toBe(422);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("in test mode sends only to the test address, marked [TEST], even for an unpublished paper", async () => {
    process.env.PUBLICATION_EMAIL_TEST_TO = "rahul1@riseresearch.com";
    getPublication.mockResolvedValue({ ...pub, status: "Paper Accepted" });
    const res = await call();
    expect(res.status).toBe(200);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("rahul1@riseresearch.com");
    expect(mail.subject).toBe("[TEST] Hello");
    expect(reserveOutreach.mock.calls[0][0]).toMatchObject({ toEmail: "rahul1@riseresearch.com", isTest: true });
  });

  it("in test mode never falls back to the real counselor when the test address is invalid", async () => {
    process.env.PUBLICATION_EMAIL_TEST_TO = "not-an-email";
    expect((await call()).status).toBe(422);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("refuses a counselor on the Unsubscribe list", async () => {
    isUnsubscribed.mockResolvedValue(true);
    expect((await call()).status).toBe(422);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("refuses a paper whose mail has already been started", async () => {
    reserveOutreach.mockResolvedValue(false);
    expect((await call()).status).toBe(409);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("refuses an address that already bounced on another paper", async () => {
    hasBounced.mockResolvedValue(true);
    expect((await call()).status).toBe(422);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(reserveOutreach).not.toHaveBeenCalled();
  });

  it("claims the paper in the database before it sends", async () => {
    await call();
    expect(reserveOutreach.mock.invocationCallOrder[0]).toBeLessThan(sendEmail.mock.invocationCallOrder[0]);
    expect(activateOutreach.mock.invocationCallOrder[0]).toBeGreaterThan(sendEmail.mock.invocationCallOrder[0]);
  });

  it("refuses a message that still has a [link placeholder]", async () => {
    const res = await call({ body: { subject: "S", body: "Book here: [Nicki's calendar link]" } });
    expect(res.status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("in test mode lets a draft with a placeholder go to the test address", async () => {
    process.env.PUBLICATION_EMAIL_TEST_TO = "rahul1@riseresearch.com";
    const res = await call({ body: { subject: "S", body: "Book here: [Nicki's calendar link]" } });
    expect(res.status).toBe(200);
    expect(sendEmail.mock.calls[0][0].to).toBe("rahul1@riseresearch.com");
  });

  it("rejects an empty subject or message, and bad JSON", async () => {
    expect((await call({ body: { subject: " ", body: "B" } })).status).toBe(400);
    expect((await call({ body: { subject: "S", body: "" } })).status).toBe(400);
    expect((await call({ body: "{not json" })).status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("does not send twice when Send is pressed twice at once", async () => {
    let release!: () => void;
    sendEmail.mockImplementationOnce(
      () => new Promise((resolve) => { release = () => resolve({ id: "g1", threadId: "t1", messageId: null }); })
    );
    const first = call();
    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1));
    expect((await call()).status).toBe(409);
    release();
    expect((await first).status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("warns, keeps the claim and never resends when the mail went but the sequence was not activated", async () => {
    activateOutreach.mockRejectedValue(new Error("db down"));
    const res = await call();
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.warning).toMatch(/Do not send it again/);
    expect(data.outreach).toBeNull();
    expect(releaseReservation).not.toHaveBeenCalled();
    expect((await call()).status).toBe(409);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("keeps the claim and warns when Gmail returns no thread id", async () => {
    sendEmail.mockResolvedValue({ id: "g1", threadId: null, messageId: null });
    const data = await (await call()).json();
    expect(data.warning).toBeTruthy();
    expect(noteSentWithoutThread).toHaveBeenCalledWith(ID);
    expect(activateOutreach).not.toHaveBeenCalled();
    expect(releaseReservation).not.toHaveBeenCalled();
  });

  it("frees the paper and reports an error when the send fails", async () => {
    sendEmail.mockRejectedValue(new Error("gmail down"));
    expect((await call()).status).toBe(500);
    expect(releaseReservation).toHaveBeenCalledWith(ID);
    expect(activateOutreach).not.toHaveBeenCalled();
  });

  it("schedules mail 2 from the .env delay (2 minutes here)", async () => {
    process.env.PUBLICATION_FOLLOWUP_DELAY = "2m";
    const before = Date.now();
    await call();
    const due = (activateOutreach.mock.calls[0][3] as Date).getTime();
    expect(due - before).toBeGreaterThanOrEqual(2 * 60 * 1000 - 1000);
    expect(due - before).toBeLessThan(2 * 60 * 1000 + 5000);
  });

  it("refuses to send anything when the delay setting is invalid", async () => {
    process.env.PUBLICATION_FOLLOWUP_DELAY = "banana";
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/PUBLICATION_FOLLOWUP_DELAY/);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("can be sent again after a failed send", async () => {
    sendEmail.mockRejectedValueOnce(new Error("gmail down"));
    expect((await call()).status).toBe(500);
    expect((await call()).status).toBe(200);
  });
});
