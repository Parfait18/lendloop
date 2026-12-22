import { describe, expect, it } from "vitest";
import { MAX_CLOCK_SKEW_MS, assertSecret, signBody, timingSafeEqual, verifySignature } from "../convex/lib/hmac";

const SECRET = "a".repeat(64);
const EP = "/n8n/reminders";
const BODY = JSON.stringify({ loanId: "abc", status: "sent" });

describe("HMAC signing", () => {
  it("should reject a signature replayed against another endpoint", async () => {
    const timestamp = String(Date.now());
    const signature = await signBody(SECRET, timestamp, "/n8n/errors", BODY);
    expect(await verifySignature({ secret: SECRET, timestamp, signature, endpoint: EP, body: BODY })).toEqual({
      ok: false,
      reason: "bad_signature",
    });
  });

  it("should accept a correctly signed request when the timestamp is fresh", async () => {
    const timestamp = String(Date.now());
    const signature = await signBody(SECRET, timestamp, EP, BODY);
    expect(await verifySignature({ secret: SECRET, timestamp, signature, endpoint: EP, body: BODY })).toEqual({ ok: true });
  });

  it("should reject the request when the body was tampered with", async () => {
    const timestamp = String(Date.now());
    const signature = await signBody(SECRET, timestamp, EP, BODY);
    const result = await verifySignature({ secret: SECRET, timestamp, signature, endpoint: EP, body: BODY.replace("sent", "failed") });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("should reject the request when it is signed with another secret", async () => {
    const timestamp = String(Date.now());
    const signature = await signBody("b".repeat(64), timestamp, EP, BODY);
    expect(await verifySignature({ secret: SECRET, timestamp, signature, endpoint: EP, body: BODY })).toEqual({
      ok: false,
      reason: "bad_signature",
    });
  });

  it("should reject a replayed request when the timestamp is too old", async () => {
    const timestamp = String(Date.now() - MAX_CLOCK_SKEW_MS - 1_000);
    const signature = await signBody(SECRET, timestamp, EP, BODY);
    expect(await verifySignature({ secret: SECRET, timestamp, signature, endpoint: EP, body: BODY })).toEqual({
      ok: false,
      reason: "stale_timestamp",
    });
  });

  it("should reject the request when headers are missing or malformed", async () => {
    expect(await verifySignature({ secret: SECRET, timestamp: null, signature: "x", endpoint: EP, body: BODY })).toEqual({
      ok: false,
      reason: "missing_headers",
    });
    expect(await verifySignature({ secret: SECRET, timestamp: "12abc", signature: "x", endpoint: EP, body: BODY })).toEqual({
      ok: false,
      reason: "bad_timestamp",
    });
  });

  it("should produce the same signature as Node's crypto module (used by n8n)", async () => {
    const { createHmac } = await import("node:crypto");
    const timestamp = "1700000000000";
    const expected = `sha256=${createHmac("sha256", SECRET).update(`${timestamp}.${EP}.${BODY}`).digest("hex")}`;
    expect(await signBody(SECRET, timestamp, EP, BODY)).toBe(expected);
  });

  it("should refuse short secrets when configuring", () => {
    expect(() => assertSecret("short", "TEST_SECRET")).toThrow(/TEST_SECRET/);
    expect(assertSecret(SECRET, "TEST_SECRET")).toBe(SECRET);
  });

  it("should compare strings without short-circuiting on length mismatch", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
  });
});
