import { afterEach, describe, expect, test } from "bun:test";

import { getSoepayConfig, getSoepayWebhookSecret, SoepayConfigurationError } from "./config.server";

const soepayEnvironmentNames = [
  "SOEPAY_ENV",
  "SOEPAY_API_TOKEN",
  "SOEPAY_API_USER_ID",
  "SOEPAY_WEBHOOK_HASH_KEY",
  "VERCEL_ENV",
] as const;

const originalSoepayEnvironment = new Map(
  soepayEnvironmentNames.map((name) => [name, process.env[name]]),
);

afterEach(() => {
  for (const name of soepayEnvironmentNames) {
    const value = originalSoepayEnvironment.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function setSoepayEnvironment(overrides: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    SOEPAY_ENV: "demo",
    SOEPAY_API_TOKEN: "api-token-test",
    SOEPAY_API_USER_ID: "api-user-test",
    SOEPAY_WEBHOOK_HASH_KEY: "webhook-key-test",
    VERCEL_ENV: "preview",
    ...overrides,
  };
  for (const name of soepayEnvironmentNames) {
    const value = values[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

describe("Soepay configuration", () => {
  test("allows demo settings on preview deployments", () => {
    setSoepayEnvironment();

    expect(getSoepayConfig()).toEqual({
      environment: "demo",
      apiBase: "https://api.spectra.team/",
      apiToken: "api-token-test",
      apiUserId: "api-user-test",
    });
    expect(getSoepayWebhookSecret()).toBe("webhook-key-test");
  });

  test("reads quoted production settings", () => {
    setSoepayEnvironment({
      SOEPAY_ENV: '"Production"',
      VERCEL_ENV: "production",
    });

    expect(getSoepayConfig()).toMatchObject({
      environment: "production",
      apiBase: "https://api.soepay.com/",
    });
    expect(getSoepayWebhookSecret()).toBe("webhook-key-test");
  });

  test("refuses demo checkout and callbacks on a production deployment", () => {
    setSoepayEnvironment({ SOEPAY_ENV: "demo", VERCEL_ENV: "production" });

    expect(() => getSoepayConfig()).toThrow(SoepayConfigurationError);
    expect(() => getSoepayConfig()).toThrow(
      "SOEPAY_ENV must be production in a production deployment",
    );
    expect(getSoepayWebhookSecret()).toBeUndefined();
  });

  test("requires SOEPAY_ENV before serving callbacks in production", () => {
    setSoepayEnvironment({ SOEPAY_ENV: undefined, VERCEL_ENV: "production" });

    expect(() => getSoepayConfig()).toThrow("Missing required environment variable: SOEPAY_ENV");
    expect(getSoepayWebhookSecret()).toBeUndefined();
  });

  test("still requires all API settings for demo checkout", () => {
    setSoepayEnvironment({ SOEPAY_API_TOKEN: "" });

    expect(() => getSoepayConfig()).toThrow(
      "Missing required environment variable: SOEPAY_API_TOKEN",
    );
  });
});
