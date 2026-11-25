import { AdminSessionRequestError } from "../../lib/admin/sessionMemory";

/** The sign-in form's message for a failed `loginAdminSession`. */
export function signInErrorText(
  error: unknown,
  text: { error: string; rateLimited: string; unavailable: string },
): string {
  if (error instanceof AdminSessionRequestError) {
    if (error.reason === "rate_limited") return text.rateLimited;
    if (error.reason === "unavailable") return text.unavailable;
    return text.error;
  }
  // The request never got an answer.
  return text.unavailable;
}
