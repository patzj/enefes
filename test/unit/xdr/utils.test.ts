import { describe, expect, it } from "vitest";
import { paddingSize } from "../../../src/xdr/utils.js";

describe("paddingSize", () => {
  it.each([
    { length: 0, expected: 0 },
    { length: 1, expected: 3 },
    { length: 2, expected: 2 },
    { length: 3, expected: 1 },
    { length: 4, expected: 0 },
    { length: 5, expected: 3 },
  ])("returns $expected bytes of padding for length $length", ({ length, expected }) => {
    expect(paddingSize(length)).toBe(expected);
  });
});
