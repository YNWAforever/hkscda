import { describe, expect, test } from "bun:test";
import { fetchPublicVolunteerOperations } from "./publicOperationsRequest";

const command = { action: "list" };

describe("fetchPublicVolunteerOperations", () => {
  test("sends the volunteer's Supabase access token, not an admin session", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const result = await fetchPublicVolunteerOperations(command, {
      turnstileToken: "challenge",
      readSession: async () => ({ data: { session: { access_token: "volunteer-token" } } }),
      fetchImpl: (async (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response(JSON.stringify({ requests: [] }), { status: 200 });
      }) as unknown as typeof fetch,
    });

    expect(result).toEqual({ requests: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("/api/volunteer/operations");
    expect(calls[0]?.init.method).toBe("POST");
    const headers = new Headers(calls[0]?.init.headers);
    expect(headers.get("authorization")).toBe("Bearer volunteer-token");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      command,
      turnstileToken: "challenge",
    });
  });

  test("does not call the API when the volunteer session has no access token", async () => {
    let called = false;
    const attempt = fetchPublicVolunteerOperations(command, {
      readSession: async () => ({ data: { session: null } }),
      fetchImpl: (async () => {
        called = true;
        return new Response("{}", { status: 200 });
      }) as unknown as typeof fetch,
    });

    await expect(attempt).rejects.toThrow("登入已失效，請重新登入後再試。");
    expect(called).toBe(false);
  });

  test("shows the public API's own sign-in message", async () => {
    const attempt = fetchPublicVolunteerOperations(command, {
      readSession: async () => ({ data: { session: { access_token: "volunteer-token" } } }),
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: "登入已過期，請重新登入" }), {
          status: 401,
        })) as unknown as typeof fetch,
    });

    await expect(attempt).rejects.toThrow("登入已過期，請重新登入");
  });
});
