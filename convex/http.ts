import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { ENDPOINTS, SIGNATURE_HEADER, TIMESTAMP_HEADER, assertSecret, verifySignature } from "./lib/hmac";
import { todayUtc } from "./lib/validation";

const MAX_BODY_BYTES = 16 * 1024;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

type SignedJson = { ok: true; data: Record<string, unknown> } | { ok: false; response: Response };

/** Size limit, HMAC + timestamp check, then JSON parse. Failure reasons are logged, not returned. */
async function readSignedJson(request: Request, endpoint: string): Promise<SignedJson> {
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) return { ok: false, response: json(413, { error: "payload_too_large" }) };

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return { ok: false, response: json(413, { error: "payload_too_large" }) };

  let secret: string;
  try {
    secret = assertSecret(env.N8N_TO_CONVEX_SECRET, "N8N_TO_CONVEX_SECRET");
  } catch (error) {
    console.error(error);
    return { ok: false, response: json(503, { error: "not_configured" }) };
  }

  const verification = await verifySignature({
    secret,
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
    endpoint,
    body,
  });
  if (!verification.ok) {
    console.warn(`Rejected n8n request: ${verification.reason}`);
    return { ok: false, response: json(401, { error: "invalid_signature" }) };
  }

  try {
    const data: unknown = JSON.parse(body);
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      return { ok: false, response: json(400, { error: "invalid_body" }) };
    }
    return { ok: true, data: data as Record<string, unknown> };
  } catch {
    return { ok: false, response: json(400, { error: "invalid_json" }) };
  }
}

function stringField(data: Record<string, unknown>, key: string, maxLength: number): string | null {
  const value = data[key];
  return typeof value === "string" && value.length > 0 && value.length <= maxLength ? value : null;
}

const http = httpRouter();

http.route({
  path: ENDPOINTS.overdueLoans,
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const signed = await readSignedJson(request, ENDPOINTS.overdueLoans);
    if (!signed.ok) return signed.response;
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today: todayUtc() });
    return json(200, { loans });
  }),
});

http.route({
  path: ENDPOINTS.reminders,
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const signed = await readSignedJson(request, ENDPOINTS.reminders);
    if (!signed.ok) return signed.response;
    const loanId = stringField(signed.data, "loanId", 64);
    const reminderKey = stringField(signed.data, "reminderKey", 80);
    const status = signed.data.status;
    const error = stringField(signed.data, "error", 300) ?? undefined;
    if (!loanId || !reminderKey || (status !== "sent" && status !== "failed")) {
      return json(400, { error: "invalid_body" });
    }
    const result = await ctx.runMutation(internal.automation.recordReminder, { loanId, reminderKey, status, error });
    return json(result.ok ? 200 : 422, result);
  }),
});

http.route({
  path: ENDPOINTS.errors,
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const signed = await readSignedJson(request, ENDPOINTS.errors);
    if (!signed.ok) return signed.response;
    const executionId = stringField(signed.data, "executionId", 64);
    const workflowName = stringField(signed.data, "workflowName", 200);
    const nodeName = stringField(signed.data, "nodeName", 200) ?? "unknown";
    const message = stringField(signed.data, "message", 2000) ?? "No message";
    if (!executionId || !workflowName) return json(400, { error: "invalid_body" });
    const result = await ctx.runMutation(internal.automation.recordWorkflowError, {
      executionId,
      workflowName,
      nodeName,
      message,
    });
    return json(200, result);
  }),
});

export default http;
