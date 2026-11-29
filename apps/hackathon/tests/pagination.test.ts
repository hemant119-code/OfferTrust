import { describe, expect, it } from "vitest";
import { pageCount, pageNumber, pageWindow, queuePageSize } from "../lib/pagination";

describe("queue pagination", () => {
  it("reads only sane page numbers from the URL", () => {
    expect(pageNumber(undefined)).toBe(1);
    expect(pageNumber("3")).toBe(3);
    expect(pageNumber(["2", "9"])).toBe(2);
    for (const bad of ["0", "-1", "1.5", "abc", "99999999"]) expect(pageNumber(bad)).toBe(1);
  });

  it("covers every row exactly once across pages", () => {
    const total = queuePageSize * 2 + 1;
    expect(pageCount(total)).toBe(3);
    expect(pageCount(0)).toBe(1);
    const windows = [1, 2, 3].map((page) => pageWindow(page));
    expect(windows.map(({ skip }) => skip)).toEqual([0, queuePageSize, queuePageSize * 2]);
    expect(windows.every(({ take }) => take === queuePageSize)).toBe(true);
  });
});
