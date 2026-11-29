import { describe, expect, it } from "vitest";
import { demoAccessRefused } from "../lib/demo-accounts";

describe("demo account isolation", () => {
  const listed = { email: "ravi@student.test", isDemo: false };
  const cohort = { email: "student07@northfield.test", isDemo: true };
  const real = { email: "someone@college.edu", isDemo: false };

  it("refuses every fictional account class when demo mode is off", () => {
    expect(demoAccessRefused(listed, false)).toBe(true);
    // Generated cohort accounts are not on the hand-maintained list; the flag covers them.
    expect(demoAccessRefused(cohort, false)).toBe(true);
    expect(demoAccessRefused({ ...listed, email: "RAVI@student.test" }, false)).toBe(true);
    expect(demoAccessRefused(real, false)).toBe(false);
  });

  it("allows fictional accounts only in demo mode", () => {
    expect(demoAccessRefused(listed, true)).toBe(false);
    expect(demoAccessRefused(cohort, true)).toBe(false);
  });
});
