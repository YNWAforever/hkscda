import { describe, expect, test } from "bun:test";

import { createSupabaseAdminAuthProvider } from "./sessionSupabase.server";

function jwtWithSubject(subject: string) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub: subject,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.signature`;
}

function providerResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("Supabase admin auth provider token parsing", () => {
  test("keeps the matching user from the trusted token response for bootstrap", async () => {
    const accessToken = jwtWithSubject("auth-user");
    const provider = createSupabaseAdminAuthProvider(
      { url: "https://auth.example.test", anonKey: "public-anon-key" },
      (async () =>
        providerResponse({
          access_token: accessToken,
          refresh_token: "refresh-next",
          expires_in: 3600,
          user: { id: "auth-user", email: "admin@example.com" },
        })) as unknown as typeof fetch,
      () => 1_000,
    );

    const tokens = await provider.refresh("refresh-old");

    expect(tokens.authUserId).toBe("auth-user");
    expect(tokens.authUser).toEqual({ id: "auth-user", email: "admin@example.com" });
  });

  test("leaves authUser absent when the response omits it or the subject differs", async () => {
    const accessToken = jwtWithSubject("auth-user");
    for (const user of [
      undefined,
      { id: "someone-else", email: "other@example.com" },
      { id: "auth-user", email: "" },
    ]) {
      const provider = createSupabaseAdminAuthProvider(
        { url: "https://auth.example.test", anonKey: "public-anon-key" },
        (async () =>
          providerResponse({
            access_token: accessToken,
            refresh_token: "refresh-next",
            expires_at: 10_000,
            user,
          })) as unknown as typeof fetch,
        () => 1_000,
      );
      const tokens = await provider.refresh("refresh-old");
      expect(tokens.authUser).toBeUndefined();
      expect(tokens.authUserId).toBe("auth-user");
    }
  });
});
