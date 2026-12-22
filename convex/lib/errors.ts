import { ConvexError } from "convex/values";

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "CONFLICT"
  | "LIMIT_REACHED";

/** Throws an error whose code and message reach the client (ConvexError data). */
export function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}
