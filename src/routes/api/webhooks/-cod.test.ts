import { describe, expect, spyOn, test } from "bun:test";

import { describeCodKeyMaterial } from "../../../lib/donations/config.server";

import { CodNotificationError } from "../../../lib/donations/cod-webhook.server";
import { handleCodWebhookRequest } from "./cod";

const request = () =>
  new Request("https://hkscda.example/api/webhooks/cod", {
    method: "POST",
    body: JSON.stringify({ data: "{}", signature: "c2ln", algorithm: "rsa-sha256" }),
    headers: { "content-type": "application/json" },
  });

describe("COD webhook response contract", () => {
  test("rejects an oversized body before parsing or processing", async () => {
    let processed = false;
    const oversized = new Request("https://hkscda.example/api/webhooks/cod", {
      method: "POST",
      body: JSON.stringify({ data: "x".repeat(3 * 1024 * 1024) }),
      headers: { "content-type": "application/json" },
    });
    expect(oversized.headers.has("content-length")).toBe(false);

    const response = await handleCodWebhookRequest(oversized, {
      enforce: async () => ({ ok: true }) as never,
      process: async () => {
        processed = true;
        return { kind: "applied" } as never;
      },
    });
    expect(response.status).toBe(413);
    expect(processed).toBe(false);
  });
  test("is registered in the generated server route tree", async () => {
    const routeTree = await Bun.file(new URL("../../../routeTree.gen.ts", import.meta.url)).text();
    expect(routeTree).toContain("./routes/api/webhooks/cod");
    expect(routeTree).toContain("'/api/webhooks/cod'");
  });

  test.each(["applied", "duplicate", "not_found", "manual_review"])(
    "acknowledges %s as exact plain success",
    async (kind) => {
      const response = await handleCodWebhookRequest(request(), {
        enforce: async () => ({ ok: true }) as never,
        process: async () => ({ kind }) as never,
      });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("success");
    },
  );

  test("returns non-success for malformed or unauthenticated envelopes", async () => {
    const response = await handleCodWebhookRequest(request(), {
      enforce: async () => ({ ok: true }) as never,
      process: async () => {
        throw new CodNotificationError("invalid_signature");
      },
    });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toBe("success");
  });

  test("returns 500 for transient database or internal failures", async () => {
    const response = await handleCodWebhookRequest(request(), {
      enforce: async () => ({ ok: true }) as never,
      process: async () => {
        throw new Error("database unavailable");
      },
    });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toBe("success");
  });
  test("rejects a malformed envelope before loading configuration", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await handleCodWebhookRequest(
        new Request("https://hkscda.example/api/webhooks/cod", {
          method: "POST",
          body: "{}",
          headers: { "content-type": "application/json" },
        }),
        {
          enforce: async () => ({ ok: true }) as never,
          getConfig: () => {
            throw new Error("must not load config");
          },
        },
      );
      expect(response.status).toBe(400);
      expect(log.mock.calls).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });
});

describe("COD configuration diagnostics", () => {
  test.each([
    [
      "Missing required environment variable: COD_ENV",
      { configurationField: "COD_ENV", reason: "missing" },
    ],
    [
      "COD_ENV must be sandbox or production",
      { configurationField: "COD_ENV", reason: "invalid_environment" },
    ],
    [
      "Missing required environment variable: COD_MERCHANT_ID",
      { configurationField: "COD_MERCHANT_ID", reason: "missing" },
    ],
    [
      "Missing required environment variable: COD_SEGMENT_ID",
      { configurationField: "COD_SEGMENT_ID", reason: "missing" },
    ],
    [
      "COD AES secret must be valid base64",
      { configurationField: "COD_AES_SECRET_BASE64", reason: "invalid_base64" },
    ],
    [
      "COD AES secret must be valid base64 (input 16 chars)",
      { configurationField: "COD_AES_SECRET_BASE64", reason: "invalid_base64", inputChars: 16 },
    ],
    [
      "COD AES secret must be canonical base64",
      { configurationField: "COD_AES_SECRET_BASE64", reason: "non_canonical_base64" },
    ],
    [
      "COD AES key must be exactly 16 or 32 bytes",
      { configurationField: "COD_AES_SECRET_BASE64", reason: "invalid_aes_key_length" },
    ],
    [
      "COD AES key must be exactly 16 or 32 bytes (decoded 24 bytes)",
      {
        configurationField: "COD_AES_SECRET_BASE64",
        reason: "invalid_aes_key_length",
        decodedBytes: 24,
      },
    ],
    [
      "COD AES key must be exactly 16 or 32 bytes (decoded 24 bytes, input 32 chars)",
      {
        configurationField: "COD_AES_SECRET_BASE64",
        reason: "invalid_aes_key_length",
        decodedBytes: 24,
        inputChars: 32,
      },
    ],
    [
      "COD private key must be a valid RSA PEM",
      { configurationField: "COD_PRIVATE_KEY_BASE64", reason: "invalid_private_key_pem" },
    ],
    [
      "COD notification public key must be a valid RSA PEM",
      {
        configurationField: "COD_NOTIFICATION_PUBLIC_KEY_BASE64",
        reason: "invalid_notification_key_pem",
      },
    ],
  ] as const)("reports only allowlisted diagnostics for %s", async (message, expectedLog) => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    let databaseCreated = false;
    try {
      const response = await handleCodWebhookRequest(request(), {
        enforce: async () => ({ ok: true }) as never,
        getConfig: () => {
          throw new Error(message!);
        },
        createClient: () => {
          databaseCreated = true;
          throw new Error("must not run");
        },
      });
      expect(response.status).toBe(503);
      expect(await response.text()).toBe("COD notification unavailable");
      expect(log.mock.calls).toEqual([
        ["COD webhook unavailable", { ...expectedLog, keyMaterial: describeCodKeyMaterial() }],
      ]);
      expect(JSON.stringify(log.mock.calls)).not.toContain("DO_NOT_LOG_THIS");
      expect(databaseCreated).toBe(false);
    } finally {
      log.mockRestore();
    }
  });

  test("returns 500 without leaking unexpected errors", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    let databaseCreated = false;
    try {
      const response = await handleCodWebhookRequest(request(), {
        enforce: async () => ({ ok: true }) as never,
        getConfig: () => {
          throw new Error("unexpected secret=DO_NOT_LOG_THIS");
        },
        createClient: () => {
          databaseCreated = true;
          throw new Error("must not run");
        },
      });
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("COD notification processing failed");
      expect(log.mock.calls).toEqual([
        ["COD notification processing failed", { configurationField: null }],
      ]);
      expect(JSON.stringify(log.mock.calls)).not.toContain("DO_NOT_LOG_THIS");
      expect(databaseCreated).toBe(false);
    } finally {
      log.mockRestore();
    }
  });
});
