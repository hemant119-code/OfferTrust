import {describe, expect, it} from "vitest";
import {offerReference} from "./api";

describe("offerReference", () => {
  const id = "0195f609-f655-749c-806d-565cea82b964";
  it("extracts an ID from a pasted verification link", () => {
    expect(offerReference("https://offertrust.test/v/" + id + "#AB12")).toBe(id);
  });
  it("rejects an incomplete reference", () => {
    expect(offerReference("https://offertrust.test/elsewhere")).toBeNull();
  });
});
