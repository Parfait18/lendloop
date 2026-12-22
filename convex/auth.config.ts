import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

// Convex validates Clerk-issued JWTs. CLERK_JWT_ISSUER_DOMAIN is the Clerk
// "Frontend API URL", set with:
// npx convex env set CLERK_JWT_ISSUER_DOMAIN <url>
export default {
  providers: [
    {
      domain: env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
