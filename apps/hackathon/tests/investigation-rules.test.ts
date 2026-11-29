import { describe, expect, it } from "vitest";
import {
  caseActions,
  canRespond,
  decisionReady,
  isSubject,
  matchBlacklist,
  normalizeIdentifier,
  publicLabel,
  type CaseState,
} from "../lib/investigation-rules";

const now = new Date("2026-11-29T10:00:00Z");
const later = new Date("2026-12-06T10:00:00Z");
const earlier = new Date("2026-11-28T10:00:00Z");
const base: CaseState = {
  status: "UNDER_INVESTIGATION",
  subjectType: "RECRUITER",
  responseDueAt: null,
  responseSkipReason: null,
  responseCount: 0,
  approverIds: [],
  reporterIds: ["reporter"],
};

describe("identifier normalization and masking", () => {
  it("canonicalizes identifiers so reports about the same scam group together", () => {
    expect(normalizeIdentifier("DOMAIN", "https://www.Acme-Careers.co/jobs?id=1")).toBe("acme-careers.co");
    expect(normalizeIdentifier("DOMAIN", "hr@acme-careers.co")).toBe("acme-careers.co");
    expect(normalizeIdentifier("PHONE", "+91 98765-43210")).toBe("9876543210");
    expect(normalizeIdentifier("UPI", "Pay.Now@YBL")).toBe("pay.now@ybl");
    expect(normalizeIdentifier("EMAIL", "not-an-email")).toBeNull();
    expect(normalizeIdentifier("PHONE", "12345")).toBeNull();
    expect(normalizeIdentifier("DOCUMENT", "abc")).toBeNull();
  });

  it("masks personal identifiers on the public list", () => {
    expect(publicLabel("EMAIL", "hiring.desk@gmail.com")).toBe("h***@gmail.com");
    expect(publicLabel("RECRUITER", "priya.hr@acme.test")).toBe("p***@acme.test");
    expect(publicLabel("PHONE", "9876543210")).toBe("******3210");
    expect(publicLabel("DOMAIN", "acme-careers.co")).toBe("acme-careers.co");
  });

  it("matches uploaded letters against active external entries", () => {
    const entries = [
      { subjectType: "DOMAIN" as const, subjectRef: "acme-careers.co" },
      { subjectType: "PHONE" as const, subjectRef: "9876543210" },
      { subjectType: "UPI" as const, subjectRef: "pay.now@ybl" },
      { subjectType: "DOCUMENT" as const, subjectRef: "f".repeat(64) },
    ];
    const letter = "Call +91 98765 43210 or visit www.acme-careers.co. Pay to Pay.Now@ybl";
    expect(
      matchBlacklist({ text: letter, emails: [], digest: "0".repeat(64) }, entries).map(
        ({ subjectType }) => subjectType,
      ),
    ).toEqual(["DOMAIN", "PHONE", "UPI"]);
    expect(
      matchBlacklist({ text: "Visit notacme-careers.com", emails: [], digest: "f".repeat(64) }, entries).map(
        ({ subjectType }) => subjectType,
      ),
    ).toEqual(["DOCUMENT"]);
  });
});

describe("investigation state machine", () => {
  it("requires a reply opportunity before a platform user can be blacklisted", () => {
    expect(caseActions(base, "admin-a", now)).toMatchObject({
      requestResponse: true,
      approve: false,
      skipResponse: false,
    });
    const waiting = { ...base, status: "AWAITING_RESPONSE" as const, responseDueAt: later };
    expect(caseActions(waiting, "admin-a", now)).toMatchObject({ approve: false, closeWindow: true });
    expect(canRespond(waiting, now)).toBe(true);
    expect(decisionReady({ ...waiting, responseCount: 1 }, now)).toBe(true);
    const closed = { ...waiting, responseDueAt: earlier };
    expect(canRespond(closed, now)).toBe(false);
    expect(caseActions(closed, "admin-a", now)).toMatchObject({ approve: true, closeWindow: false });
  });

  it("lets external identifiers proceed only after recording why there is no reply", () => {
    const external = { ...base, subjectType: "UPI" as const };
    expect(caseActions(external, "admin-a", now)).toMatchObject({
      requestResponse: false,
      skipResponse: true,
      approve: false,
    });
    expect(
      caseActions({ ...external, responseSkipReason: "Scam UPI ID, no account holder" }, "admin-a", now)
        .approve,
    ).toBe(true);
  });

  it("needs two distinct admins and excludes anyone who filed a report", () => {
    const ready = { ...base, subjectType: "DOMAIN" as const, responseSkipReason: "External domain" };
    expect(caseActions(ready, "reporter", now).approve).toBe(false);
    expect(caseActions({ ...ready, approverIds: ["admin-a"] }, "admin-a", now).approve).toBe(false);
    expect(caseActions({ ...ready, approverIds: ["admin-a"] }, "admin-b", now).approve).toBe(true);
  });

  it("closes every action once a decision is recorded", () => {
    for (const status of ["BLACKLISTED", "DISMISSED"] as const) {
      expect(Object.values(caseActions({ ...base, status }, "admin-a", now)).some(Boolean)).toBe(false);
    }
  });

  it("identifies the reported party, including company admins for company cases", () => {
    const admin = { id: "u1", role: "COMPANY_ADMIN", companyId: "c1" };
    expect(isSubject(admin, { subjectType: "COMPANY", subjectRef: "c1" })).toBe(true);
    expect(isSubject({ ...admin, role: "HR" }, { subjectType: "COMPANY", subjectRef: "c1" })).toBe(false);
    expect(isSubject(admin, { subjectType: "RECRUITER", subjectRef: "u1" })).toBe(true);
    expect(isSubject(admin, { subjectType: "EMAIL", subjectRef: "u1" })).toBe(false);
  });
});
