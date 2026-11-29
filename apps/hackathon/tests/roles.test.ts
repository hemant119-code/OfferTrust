import { describe, expect, it } from "vitest";
import { canAccessDashboard, dashboards } from "../lib/roles";
import { canReadOfferDocument } from "../lib/offer-access";

describe("role boundaries", () => {
  it("only allows each role's own workspace and its subroutes", () => {
    for (const [role, path] of Object.entries(dashboards)) {
      for (const destination of Object.values(dashboards)) {
        expect(canAccessDashboard(role as keyof typeof dashboards, destination)).toBe(destination === path);
        expect(canAccessDashboard(role as keyof typeof dashboards, destination + "/settings")).toBe(
          destination === path,
        );
      }
    }
    expect(canAccessDashboard("HR", "/hr-other")).toBe(false);
  });

  it("restricts downloads to the candidate, the issuing organization and the platform admin", () => {
    const offer = { companyId: "acme", candidateId: "ravi" };
    expect(canReadOfferDocument({ id: "ravi", companyId: null, role: "CANDIDATE" }, offer)).toBe(true);
    expect(canReadOfferDocument({ id: "ananya", companyId: null, role: "CANDIDATE" }, offer)).toBe(false);
    expect(canReadOfferDocument({ id: "recruiter", companyId: "acme", role: "HR" }, offer)).toBe(true);
    expect(canReadOfferDocument({ id: "recruiter", companyId: "globex", role: "HR" }, offer)).toBe(false);
    expect(canReadOfferDocument({ id: "admin", companyId: "globex", role: "COMPANY_ADMIN" }, offer)).toBe(
      false,
    );
    expect(canReadOfferDocument({ id: "admin", companyId: null, role: "ADMIN" }, offer)).toBe(true);
  });
});
