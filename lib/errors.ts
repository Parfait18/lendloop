import { ConvexError } from "convex/values";

/** User-facing message: our ConvexError messages are safe to show, anything else stays generic. */
export function toErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: unknown };
    if (data && typeof data.message === "string") return data.message;
  }
  return "Something went wrong. Please try again.";
}
