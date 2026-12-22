// HMAC-SHA256 request signing shared by both directions of the Convex <-> n8n integration.
// Signed message: `${timestamp}.${endpoint}.${rawBody}`. The timestamp (ms since epoch) bounds replay, and the
// endpoint name binds a signature to one route, so a captured call cannot be replayed against another route.

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const IDEMPOTENCY_HEADER = "x-idempotency-key";
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
export const MIN_SECRET_LENGTH = 32;

const encoder = new TextEncoder();

export function assertSecret(secret: string | undefined, name: string): string {
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`${name} is missing or shorter than ${MIN_SECRET_LENGTH} characters.`);
  }
  return secret;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Endpoint names shared by both sides; each one is part of the signed message. */
export const ENDPOINTS = {
  loanEvents: "lendloop/loan-events",
  overdueLoans: "/n8n/overdue-loans",
  reminders: "/n8n/reminders",
  errors: "/n8n/errors",
} as const;

export async function signBody(secret: string, timestamp: string, endpoint: string, body: string): Promise<string> {
  return `sha256=${await hmacHex(secret, `${timestamp}.${endpoint}.${body}`)}`;
}

/** Constant-time comparison so the check does not leak how many characters matched. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type VerifyFailure = "missing_headers" | "bad_timestamp" | "stale_timestamp" | "bad_signature";
export type VerifyResult = { ok: true } | { ok: false; reason: VerifyFailure };

export async function verifySignature(input: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  endpoint: string;
  body: string;
  now?: number;
}): Promise<VerifyResult> {
  const { secret, timestamp, signature, endpoint, body } = input;
  const now = input.now ?? Date.now();
  if (!timestamp || !signature) return { ok: false, reason: "missing_headers" };
  if (!/^\d{1,16}$/.test(timestamp)) return { ok: false, reason: "bad_timestamp" };
  if (Math.abs(now - Number(timestamp)) > MAX_CLOCK_SKEW_MS) {
    return { ok: false, reason: "stale_timestamp" };
  }
  const expected = await signBody(secret, timestamp, endpoint, body);
  return timingSafeEqual(expected, signature) ? { ok: true } : { ok: false, reason: "bad_signature" };
}
