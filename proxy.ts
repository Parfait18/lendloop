import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes the Clerk session available to the app. Access is checked at the resource level,
// as Clerk recommends: protected pages render a sign-in prompt, and every Convex query
// and mutation re-checks identity and role on the server.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/(.*)",
  ],
};
