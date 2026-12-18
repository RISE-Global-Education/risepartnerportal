import { describe, expect, it } from "vitest";
import {
  assignOutreachLead,
  buildWebhookPayload,
  cleanCity,
  cleanCountry,
  gradeLabel,
  parsePocDetails,
  sendBlockReason,
  statusesThatMayMoveTo,
} from "./school-outreach-rules";

describe("assignOutreachLead", () => {
  it("assigns the US, UK and Canada to Nicki", () => {
    for (const c of ["United States", "USA", "United Kingdom", "UK", "England", "Canada"]) {
      expect(assignOutreachLead(c)).toBe("Nicki");
    }
  });

  it("ignores case and stray whitespace", () => {
    expect(assignOutreachLead("  canada\t")).toBe("Nicki");
    expect(assignOutreachLead("UNITED  STATES")).toBe("Nicki");
  });

  it("assigns every other country, and a missing one, to Muskaan", () => {
    for (const c of ["India", "Singapore", "United Arab Emirates", "Qatar\t", "", null, undefined]) {
      expect(assignOutreachLead(c)).toBe("Muskaan");
    }
  });
});

describe("cleanCountry", () => {
  it("trims tabs and collapses spaces", () => {
    expect(cleanCountry("South Korea\t")).toBe("South Korea");
    expect(cleanCountry(null)).toBe("");
  });
});

describe("cleanCity", () => {
  it("keeps real cities, tidying whitespace", () => {
    expect(cleanCity(" Monroe Township,  New Jersey ")).toBe("Monroe Township, New Jersey");
    expect(cleanCity(null)).toBe("");
  });

  it("blanks emails and pasted notes", () => {
    expect(cleanCity("someone@example.com")).toBe("");
    expect(cleanCity("need help in Extended Essay ".repeat(5))).toBe("");
  });
});

describe("statusesThatMayMoveTo", () => {
  it("lets status move forward or repeat, never backwards", () => {
    expect(statusesThatMayMoveTo("Pending")).toEqual(["Pending"]);
    expect(statusesThatMayMoveTo("In Progress")).toEqual(["Pending", "In Progress"]);
    expect(statusesThatMayMoveTo("Completed")).toEqual(["Pending", "In Progress", "Completed"]);
  });
});

describe("parsePocDetails", () => {
  it("trims the fields and lower-cases the email", () => {
    expect(
      parsePocDetails({ pocName: "  Olivia  Carter ", pocDesignation: "Counselor", pocEmail: " Olivia@School.EDU " })
    ).toEqual({
      ok: true,
      value: { pocName: "Olivia Carter", pocDesignation: "Counselor", pocEmail: "olivia@school.edu" },
    });
  });

  it("rejects missing, non-text, invalid or overlong fields", () => {
    expect(parsePocDetails({ pocName: "", pocDesignation: 5, pocEmail: "a@b.co" })).toEqual({
      ok: false,
      error: "Add the school counselor's name, designation first.",
    });
    expect(parsePocDetails({ pocName: "A", pocDesignation: "B", pocEmail: "a@b" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/not valid/),
    });
    expect(parsePocDetails({ pocName: "A".repeat(201), pocDesignation: "B", pocEmail: "a@b.co" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/too long/),
    });
  });
});

describe("sendBlockReason", () => {
  const ready = {
    pocName: "Olivia Carter",
    pocDesignation: "College Counselor",
    pocEmail: "olivia@school.edu",
    sent: false,
  };

  it("allows sending when all three fields are filled and it has not been sent", () => {
    expect(sendBlockReason(ready)).toBeNull();
  });

  it("names the missing fields", () => {
    expect(sendBlockReason({ ...ready, pocName: "", pocEmail: " " })).toBe(
      "Add the school counselor's name, email first."
    );
  });

  it("rejects an invalid email", () => {
    expect(sendBlockReason({ ...ready, pocEmail: "olivia@school" })).toMatch(/not valid/);
  });

  it("blocks a second send", () => {
    expect(sendBlockReason({ ...ready, sent: true })).toBe("Already sent.");
  });
});

describe("gradeLabel", () => {
  it("writes every spelling of a school year as 'Grade N'", () => {
    for (const raw of ["Grade 11", "11th Grade", "11th", "11", " grade  11 "]) {
      expect(gradeLabel(raw)).toBe("Grade 11");
    }
  });

  it("keeps other values as typed", () => {
    expect(gradeLabel("Gap Year")).toBe("Gap Year");
    expect(gradeLabel("JC1")).toBe("JC1");
    expect(gradeLabel(null)).toBe("");
  });
});

describe("buildWebhookPayload", () => {
  it("produces exactly the fields Make expects", () => {
    const payload = buildWebhookPayload(
      {
        id: "P-1",
        studentName: "Test Student",
        school: "Test School",
        grade: "Grade 11",
        country: "India",
        city: "Mumbai",
        assignedTo: "Muskaan",
      },
      { pocName: "Rahul", pocDesignation: "Counselor", pocEmail: "rahul@school.edu" },
      "https://portal.example/api/school-outreach/status"
    );
    expect(Object.keys(payload).sort()).toEqual(
      [
        "assignee",
        "callbackUrl",
        "city",
        "country",
        "grade",
        "leadId",
        "pocDesignation",
        "pocEmail",
        "pocName",
        "school",
        "studentName",
      ].sort()
    );
    expect(payload).toMatchObject({ leadId: "P-1", assignee: "Muskaan", pocEmail: "rahul@school.edu" });
  });
});
