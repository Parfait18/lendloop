import { defineApp } from "convex/server";
import { v } from "convex/values";

// Declared environment variables: typed access via `env` and validated at deploy time.
const app = defineApp({
  env: {
    // Clerk "Frontend API URL"; Convex only trusts JWTs from this issuer.
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    // Optional so the app deploys before n8n exists; delivery fails loudly (and retries) until set.
    N8N_REQUEST_WEBHOOK_URL: v.optional(v.string()),
    CONVEX_TO_N8N_SECRET: v.optional(v.string()),
    N8N_TO_CONVEX_SECRET: v.optional(v.string()),
  },
});

export default app;
