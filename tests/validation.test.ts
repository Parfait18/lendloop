import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { cleanText, isValidDate, rangesOverlap, validateLoanDates } from "../convex/lib/validation";

describe("validation helpers", () => {
  it("should flatten line breaks and control characters in single-line fields", () => {
    expect(cleanText("Drill\r\nBcc: evil@example.com\u2028x\tY", "Name", 80)).toBe("Drill Bcc: evil@example.com x Y");
  });

  it("should keep line breaks in multi-line fields but drop other control characters", () => {
    expect(cleanText("Line 1\nLine 2\u0007", "Description", 500, { multiline: true })).toBe("Line 1\nLine 2");
  });

  it("should accept real calendar dates only", () => {
    expect(isValidDate("2026-02-28")).toBe(true);
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("26-02-01")).toBe(false);
  });

  it("should detect overlapping inclusive ranges", () => {
    expect(rangesOverlap("2026-01-01", "2026-01-05", "2026-01-05", "2026-01-07")).toBe(true);
    expect(rangesOverlap("2026-01-01", "2026-01-04", "2026-01-05", "2026-01-07")).toBe(false);
  });

  it("should reject loans that start in the past or end before they start", () => {
    expect(() => validateLoanDates("2026-01-01", "2026-01-03", "2026-01-02")).toThrow(ConvexError);
    expect(() => validateLoanDates("2026-01-05", "2026-01-03", "2026-01-02")).toThrow(ConvexError);
  });

  it("should reject loans longer than the maximum duration", () => {
    expect(() => validateLoanDates("2026-01-02", "2026-03-02", "2026-01-02")).toThrow(ConvexError);
    expect(() => validateLoanDates("2026-01-02", "2026-01-10", "2026-01-02")).not.toThrow();
  });

  it("should trim text, strip control characters and enforce limits", () => {
    expect(cleanText("  Drill\u0007  ", "Name", 10)).toBe("Drill");
    expect(() => cleanText("   ", "Name", 10)).toThrow(ConvexError);
    expect(() => cleanText("x".repeat(11), "Name", 10)).toThrow(ConvexError);
  });
});
