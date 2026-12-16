import { describe, expect, test } from "bun:test";

import { issueAdminSessionAssertion, verifyAdminSessionAssertion } from "./sessionAssertion.server";

const SECRET = "local unit test assertion signing key one";
const OTHER_SECRET = "local unit test assertion signing key two";
const NOW = 1_800_000_000_000;

function jwt(sub: string, expiresAtMs = NOW + 3_600_000, nonce = "first") {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub,
    exp: Math.floor(expiresAtMs / 1000),
    jti: nonce,
  })}.signature`;
}

describe("admin session assertions", () => {
  test("issue a 30-second assertion bound to the exact token and subject", () => {
    const accessToken = jwt("auth-a");
    const issued = issueAdminSessionAssertion({
      accessToken,
      authUserId: "auth-a",
      expiresAt: NOW + 3_600_000,
      now: NOW,
      secret: SECRET,
    });

    expect(issued?.expiresAt).toBe(NOW + 30_000);
    expect(
      verifyAdminSessionAssertion({
        assertion: issued!.token,
        accessToken,
        now: NOW + 29_999,
        secret: SECRET,
      }),
    ).toEqual({ authUserId: "auth-a", expiresAt: NOW + 30_000 });
  });

  test("never outlive the bearer token", () => {
    const accessToken = jwt("auth-a", NOW + 10_000);
    const issued = issueAdminSessionAssertion({
      accessToken,
      authUserId: "auth-a",
      expiresAt: NOW + 10_000,
      now: NOW,
      secret: SECRET,
    });

    expect(issued?.expiresAt).toBe(NOW + 10_000);
    expect(
      verifyAdminSessionAssertion({
        assertion: issued!.token,
        accessToken,
        now: NOW + 10_000,
        secret: SECRET,
      }),
    ).toBeNull();
  });

  test("reject a tampered payload, signature, or a different signing secret", () => {
    const accessToken = jwt("auth-a");
    const issued = issueAdminSessionAssertion({
      accessToken,
      authUserId: "auth-a",
      expiresAt: NOW + 3_600_000,
      now: NOW,
      secret: SECRET,
    })!;
    const [version, payload, signature] = issued.token.split(".");
    const decoded = JSON.parse(Buffer.from(payload!, "base64url").toString("utf8")) as {
      sub: string;
    };
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...decoded, sub: "auth-b" }),
      "utf8",
    ).toString("base64url");

    for (const candidate of [
      `${version}.${tamperedPayload}.${signature}`,
      `${version}.${payload}.${signature!.slice(0, -1)}x`,
      issued.token,
    ]) {
      expect(
        verifyAdminSessionAssertion({
          assertion: candidate,
          accessToken,
          now: NOW,
          secret: candidate === issued.token ? OTHER_SECRET : SECRET,
        }),
      ).toBeNull();
    }
  });

  test("reject reuse with another bearer token or subject, and expired assertions", () => {
    const accessToken = jwt("auth-a");
    const issued = issueAdminSessionAssertion({
      accessToken,
      authUserId: "auth-a",
      expiresAt: NOW + 3_600_000,
      now: NOW,
      secret: SECRET,
    })!;

    expect(
      verifyAdminSessionAssertion({
        assertion: issued.token,
        accessToken: jwt("auth-a", NOW + 3_600_000, "rotated"),
        now: NOW,
        secret: SECRET,
      }),
    ).toBeNull();
    expect(
      verifyAdminSessionAssertion({
        assertion: issued.token,
        accessToken: jwt("auth-b", NOW + 3_600_000, "other-subject"),
        now: NOW,
        secret: SECRET,
      }),
    ).toBeNull();
    expect(
      verifyAdminSessionAssertion({
        assertion: issued.token,
        accessToken,
        now: NOW + 30_000,
        secret: SECRET,
      }),
    ).toBeNull();
  });

  test("stay disabled without a dedicated 32-byte secret", () => {
    const accessToken = jwt("auth-a");
    expect(
      issueAdminSessionAssertion({
        accessToken,
        authUserId: "auth-a",
        expiresAt: NOW + 3_600_000,
        now: NOW,
        secret: "too-short",
      }),
    ).toBeNull();
    expect(
      issueAdminSessionAssertion({
        accessToken,
        authUserId: "auth-a",
        expiresAt: NOW + 500,
        now: NOW,
        secret: SECRET,
      }),
    ).toBeNull();
    expect(
      verifyAdminSessionAssertion({
        assertion: "v1.payload.signature",
        accessToken,
        now: NOW,
        secret: null,
      }),
    ).toBeNull();
  });
});
