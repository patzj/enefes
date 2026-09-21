import { describe, expect, it } from "vitest";
import { paddingSize } from "../../src/xdr/utils";

describe("paddingSize", () => {
  it.each([
    [0, 0],
    [3, 1],
    [2, 2],
    [1, 3],
    [0, 4],
    [3, 5],
  ])("returns %i bytes of padding for length %i", (expected, length) => {
    expect(paddingSize(length)).toBe(expected);
  });
});
