import { describe, expect, it } from "vitest";
import { buildPartnerCsv, countStudents, splitEmails, type ExportPartner } from "./partner-export";

const partner: ExportPartner = {
  companyName: 'Acme "A"',
  counselorId: "PR1000",
  email: "a@x.com, b@x.com",
  country: " India ",
  capacity: "2",
  partnerType: "Counsellor",
  workshopType: "",
  followUpStatus: "Rejected",
  pocNames: ["=Kay", "Lee"],
  pocEmails: ["a@x.com"],
  risePoc: ["Yash"],
};

describe("countStudents", () => {
  it("splits by status, skips drops and does not count an applicant as a lead", () => {
    const counts = countStudents(
      [
        { email: "c@x.com", followUpStatus: "Client" },
        { email: "i@x.com", followUpStatus: "AWA1" },
        { email: "s@x.com", followUpStatus: null },
        { email: "d@x.com", followUpStatus: "Drop" },
      ],
      ["C@x.com", "d@x.com", ""]
    );
    expect(counts).toEqual({ leads: 2, applications: 1, interviews: 1, clients: 1 });
  });
});

describe("splitEmails", () => {
  it("handles commas, 'and' and blanks", () => {
    expect(splitEmails("a@x.com and b@x.com; a@x.com")).toEqual(["a@x.com", "b@x.com"]);
    expect(splitEmails("")).toEqual([]);
  });
});

describe("buildPartnerCsv", () => {
  it("writes one row per email, escaped, with totals", () => {
    const csv = buildPartnerCsv(
      [partner, { ...partner, counselorId: "PR0999", email: "" }],
      new Map([["PR1000", { leads: 1, applications: 0, interviews: 2, clients: 3 }]])
    );
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('"PR0999",""');
    expect(lines[2]).toBe(
      '"Acme ""A""","PR1000","a@x.com","India","2","Counsellor","","Rejected","\'=Kay; Lee","a@x.com","Yash","1","0","2","3","6"'
    );
    expect(lines[3]).toContain('"b@x.com"');
  });
});
