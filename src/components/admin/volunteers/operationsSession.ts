/** Who is signed in: not known yet, nobody, or a person. */
export type OperationsSessionState =
  | { status: "checking" }
  | { status: "signedOut" }
  | { status: "signedIn"; userId: string };

const signedOut: OperationsSessionState = { status: "signedOut" };

export function sessionFromAdmin(tokens: { authUserId: string } | null): OperationsSessionState {
  return tokens ? { status: "signedIn", userId: tokens.authUserId } : signedOut;
}

/**
 * A failed refresh is not a sign-out. Rate limits and outages leave the shell's session in
 * place; only a snapshot that is actually gone means staff have to sign in again.
 */
export function sessionAfterAdminRefreshFailure(
  snapshot: { authUserId: string } | null,
): OperationsSessionState {
  return sessionFromAdmin(snapshot);
}
