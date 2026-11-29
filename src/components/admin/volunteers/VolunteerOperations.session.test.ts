import { describe, expect, test } from "bun:test";
import { sessionAfterAdminRefreshFailure } from "./operationsSession";

describe("sessionAfterAdminRefreshFailure", () => {
  test("keeps the workspace when the shell still holds a session", () => {
    expect(sessionAfterAdminRefreshFailure({ authUserId: "staff-1" })).toEqual({
      status: "signedIn",
      userId: "staff-1",
    });
  });

  test("sends staff to sign in only when the session is actually gone", () => {
    expect(sessionAfterAdminRefreshFailure(null)).toEqual({ status: "signedOut" });
  });

  test("the operations screen uses that result after a failed refresh", async () => {
    const source = await Bun.file(new URL("./VolunteerOperations.tsx", import.meta.url)).text();
    expect(source).toContain("setSession(sessionAfterAdminRefreshFailure(adminSessionSnapshot()))");
  });
});
