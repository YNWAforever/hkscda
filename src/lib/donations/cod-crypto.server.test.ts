import { createHash, generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, test } from "bun:test";

import {
  describeCodKeyMaterial,
  getCodConfig,
  getCodConfigurationDiagnostics,
  getCodWebhookConfig,
} from "./config.server";
import {
  aesCbcDecrypt,
  aesCbcEncrypt,
  createCodRequestEnvelope,
  decodeBase64Strict,
  encodeBase64,
  getCodCipherSuite,
  signRsaSha256,
  verifyCodNotification,
  verifyRsaSha256,
} from "./cod-crypto.server";

const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherKeyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privateKeyPem = keyPair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const publicKeyPem = keyPair.publicKey.export({ type: "spki", format: "pem" }).toString();
const otherPublicKeyPem = otherKeyPair.publicKey.export({ type: "spki", format: "pem" }).toString();

const codEnvironmentNames = [
  "COD_ENV",
  "COD_MERCHANT_ID",
  "COD_SEGMENT_ID",
  "COD_AES_SECRET_BASE64",
  "COD_PRIVATE_KEY_BASE64",
  "COD_NOTIFICATION_PUBLIC_KEY_BASE64",
] as const;

const originalCodEnvironment = new Map(
  codEnvironmentNames.map((name) => [name, process.env[name]]),
);

afterEach(() => {
  for (const name of codEnvironmentNames) {
    const value = originalCodEnvironment.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function setValidCodEnvironment(
  overrides: Partial<Record<(typeof codEnvironmentNames)[number], string>> = {},
) {
  const values: Record<(typeof codEnvironmentNames)[number], string> = {
    COD_ENV: "sandbox",
    COD_MERCHANT_ID: "merchant-test",
    COD_SEGMENT_ID: "segment-test",
    COD_AES_SECRET_BASE64: Buffer.alloc(16, 7).toString("base64"),
    COD_PRIVATE_KEY_BASE64: Buffer.from(privateKeyPem, "utf8").toString("base64"),
    COD_NOTIFICATION_PUBLIC_KEY_BASE64: Buffer.from(publicKeyPem, "utf8").toString("base64"),
  };

  for (const name of codEnvironmentNames) process.env[name] = overrides[name] ?? values[name];
}

describe("COD configuration", () => {
  test("strictly decodes base64 AES material and accepts 16-byte and 32-byte keys", () => {
    expect(decodeBase64Strict(Buffer.alloc(16, 1).toString("base64"), "AES secret")).toEqual(
      Buffer.alloc(16, 1),
    );
    expect(getCodCipherSuite(Buffer.alloc(16))).toBe("aes-128-cbc-pkcs7-with-rsa-sha256");
    expect(getCodCipherSuite(Buffer.alloc(32))).toBe("aes-256-cbc-pkcs7-with-rsa-sha256");
  });

  test("rejects malformed base64 and unsupported AES key lengths", () => {
    expect(() => decodeBase64Strict("not base64!", "AES secret")).toThrow("valid base64");
    expect(() => decodeBase64Strict("AB==", "AES secret")).toThrow("canonical base64");
    expect(() => getCodCipherSuite(Buffer.alloc(24))).toThrow("16 or 32 bytes");
  });

  test("reads COD configuration lazily and derives the sandbox API base", () => {
    setValidCodEnvironment();

    expect(getCodConfig()).toMatchObject({
      environment: "sandbox",
      merchantId: "merchant-test",
      segmentId: "segment-test",
      apiBase: "https://aqs-api.sandbox-codpayment.com",
      cipherSuite: "aes-128-cbc-pkcs7-with-rsa-sha256",
    });
  });

  test("webhook configuration needs only the notification key and merchant identifiers", () => {
    setValidCodEnvironment();
    delete process.env.COD_AES_SECRET_BASE64;
    delete process.env.COD_PRIVATE_KEY_BASE64;

    expect(getCodWebhookConfig()).toMatchObject({
      environment: "sandbox",
      merchantId: "merchant-test",
      segmentId: "segment-test",
    });
    expect(getCodWebhookConfig().notificationPublicKey.asymmetricKeyType).toBe("rsa");
    expect(() => getCodConfig()).toThrow(
      "Missing required environment variable: COD_AES_SECRET_BASE64",
    );
  });

  test("webhook configuration still requires a valid notification public key", () => {
    setValidCodEnvironment({ COD_NOTIFICATION_PUBLIC_KEY_BASE64: "" });
    expect(() => getCodWebhookConfig()).toThrow(
      "Missing required environment variable: COD_NOTIFICATION_PUBLIC_KEY_BASE64",
    );

    setValidCodEnvironment({
      COD_NOTIFICATION_PUBLIC_KEY_BASE64: Buffer.from(privateKeyPem, "utf8").toString("base64"),
    });
    expect(() => getCodWebhookConfig()).toThrow("notification public key");
  });

  test("normalises COD_ENV casing, quotes and surrounding credential whitespace", () => {
    setValidCodEnvironment({
      COD_ENV: ' "Production" ',
      COD_MERCHANT_ID: " merchant-test ",
      COD_SEGMENT_ID: " segment-test ",
    });

    expect(getCodConfig()).toMatchObject({
      environment: "production",
      merchantId: "merchant-test",
      segmentId: "segment-test",
      apiBase: "https://aqs-api.codpayment.com",
    });
  });

  test("normalises Base64 transport artifacts for COD key material", () => {
    const aesKey = Buffer.alloc(16, 0xfb);
    const urlSafeAes = aesKey
      .toString("base64")
      .replace(/\+/gu, "-")
      .replace(/\//gu, "_")
      .replace(/=+$/u, "");
    const privateKeyBase64 = Buffer.from(privateKeyPem, "utf8").toString("base64");
    setValidCodEnvironment({
      COD_AES_SECRET_BASE64: ` "${urlSafeAes}"\n`,
      COD_PRIVATE_KEY_BASE64: `'${privateKeyBase64.slice(0, 40)}\n${privateKeyBase64.slice(40)}'`,
      COD_NOTIFICATION_PUBLIC_KEY_BASE64: Buffer.from(publicKeyPem, "utf8").toString("base64"),
    });

    const config = getCodConfig();
    expect(config.aesKey).toEqual(aesKey);
    expect(config.privateKey.asymmetricKeyType).toBe("rsa");
    expect(config.notificationPublicKey.asymmetricKeyType).toBe("rsa");
  });

  test("unwraps one nested Base64 layer for COD key material", () => {
    const aesKey = Buffer.alloc(16, 0xfb);
    setValidCodEnvironment({
      COD_AES_SECRET_BASE64: Buffer.from(aesKey.toString("base64"), "utf8").toString("base64"),
      COD_PRIVATE_KEY_BASE64: Buffer.from(
        Buffer.from(privateKeyPem, "utf8").toString("base64"),
        "utf8",
      ).toString("base64"),
    });

    const config = getCodConfig();
    expect(config.aesKey).toEqual(aesKey);
    expect(config.cipherSuite).toBe("aes-128-cbc-pkcs7-with-rsa-sha256");
    expect(config.privateKey.asymmetricKeyType).toBe("rsa");
  });

  test("reports the decoded byte count for an unsupported AES key length", () => {
    setValidCodEnvironment({
      COD_AES_SECRET_BASE64: Buffer.alloc(24, 5).toString("base64"),
    });

    expect(() => getCodConfig()).toThrow(
      "COD AES key must be exactly 16 or 32 bytes (decoded 24 bytes, input 32 chars)",
    );
    let error: unknown;
    try {
      getCodConfig();
    } catch (caught) {
      error = caught;
    }
    expect(getCodConfigurationDiagnostics(error)).toEqual({
      configurationField: "COD_AES_SECRET_BASE64",
      reason: "invalid_aes_key_length",
      decodedBytes: 24,
      inputChars: 32,
      inputIsHex: false,
      decodedText: false,
      decodedHex: false,
    });
  });

  test("reports safe diagnostics for non-Base64 AES material", () => {
    const malformed = "not base64! and more characters!!";
    setValidCodEnvironment({ COD_AES_SECRET_BASE64: `"${malformed}"` });

    expect(() => getCodConfig()).toThrow("COD AES secret must be valid base64");
    let error: unknown;
    try {
      getCodConfig();
    } catch (caught) {
      error = caught;
    }
    expect(getCodConfigurationDiagnostics(error)).toEqual({
      configurationField: "COD_AES_SECRET_BASE64",
      reason: "invalid_base64",
      decodedBytes: null,
      inputChars: malformed.replace(/\s+/gu, "").length,
      inputIsHex: false,
      decodedText: null,
      decodedHex: null,
    });
  });

  test("classifies hex-shaped AES configuration without exposing the value", () => {
    const hexKey = Array.from({ length: 32 }, (_, index) => (index % 16).toString(16)).join("");
    setValidCodEnvironment({ COD_AES_SECRET_BASE64: hexKey });

    let error: unknown;
    try {
      getCodConfig();
    } catch (caught) {
      error = caught;
    }
    expect(getCodConfigurationDiagnostics(error)).toEqual({
      configurationField: "COD_AES_SECRET_BASE64",
      reason: "invalid_aes_key_length",
      decodedBytes: 24,
      inputChars: 32,
      inputIsHex: true,
      decodedText: false,
      decodedHex: false,
    });
  });

  test("classifies Base64-wrapped hex text without exposing the value", () => {
    const hexText = Array.from({ length: 64 }, (_, index) => (index % 16).toString(16)).join("");
    setValidCodEnvironment({
      COD_AES_SECRET_BASE64: Buffer.from(hexText, "utf8").toString("base64"),
    });

    let error: unknown;
    try {
      getCodConfig();
    } catch (caught) {
      error = caught;
    }
    expect(getCodConfigurationDiagnostics(error)).toEqual({
      configurationField: "COD_AES_SECRET_BASE64",
      reason: "invalid_aes_key_length",
      decodedBytes: 64,
      inputChars: 88,
      inputIsHex: false,
      decodedText: true,
      decodedHex: true,
    });
  });

  test("rejects malformed PEM key material", () => {
    setValidCodEnvironment({
      COD_PRIVATE_KEY_BASE64: Buffer.from("not a PEM", "utf8").toString("base64"),
    });

    expect(() => getCodConfig()).toThrow("private key");
  });

  test("rejects a private PEM supplied as the notification public key", () => {
    setValidCodEnvironment({
      COD_NOTIFICATION_PUBLIC_KEY_BASE64: Buffer.from(privateKeyPem, "utf8").toString("base64"),
    });

    expect(() => getCodConfig()).toThrow("notification public key");
  });

  test("rejects unsupported COD environments", () => {
    setValidCodEnvironment({ COD_ENV: "development" });

    expect(() => getCodConfig()).toThrow("COD_ENV must be sandbox or production");
  });

  test("describes COD key material shapes without emitting secrets", () => {
    const aesKey = Buffer.alloc(16, 0xfb);
    setValidCodEnvironment({ COD_AES_SECRET_BASE64: aesKey.toString("base64") });

    const described = describeCodKeyMaterial();
    const spkiSha256 = createHash("sha256")
      .update(keyPair.publicKey.export({ type: "spki", format: "der" }))
      .digest("hex");
    expect(described.COD_AES_SECRET_BASE64).toMatchObject({
      state: "encoded",
      inputChars: 24,
      decodedBytes: 16,
      kind: "aes_128_byte_candidate",
    });
    expect(described.COD_PRIVATE_KEY_BASE64).toMatchObject({
      state: "encoded",
      kind: "rsa_private_key_pem",
      rsaBits: 2048,
      spkiSha256,
    });
    expect(described.COD_NOTIFICATION_PUBLIC_KEY_BASE64).toMatchObject({
      state: "encoded",
      kind: "rsa_public_key_pem",
      rsaBits: 2048,
      spkiSha256,
    });
    expect(JSON.stringify(described)).not.toContain(aesKey.toString("base64"));
  });

  test("classifies DER public key and opaque binary material", () => {
    const derSpki = keyPair.publicKey.export({ type: "spki", format: "der" });
    setValidCodEnvironment({
      COD_AES_SECRET_BASE64: Buffer.from(derSpki).toString("base64"),
      COD_PRIVATE_KEY_BASE64: Buffer.alloc(10, 0xff).toString("base64"),
      COD_NOTIFICATION_PUBLIC_KEY_BASE64: "",
    });

    const described = describeCodKeyMaterial();
    expect(described.COD_AES_SECRET_BASE64).toMatchObject({
      state: "encoded",
      inputChars: 392,
      decodedBytes: 294,
      kind: "rsa_public_key_der",
      rsaBits: 2048,
    });
    expect(described.COD_PRIVATE_KEY_BASE64).toMatchObject({
      state: "encoded",
      decodedBytes: 10,
      kind: "binary",
    });
    expect(described.COD_NOTIFICATION_PUBLIC_KEY_BASE64).toMatchObject({
      state: "missing",
      kind: null,
    });
  });
});

describe("COD request cryptography", () => {
  test.each([
    ["AES-128", Buffer.alloc(16, 9)],
    ["AES-256", Buffer.alloc(32, 10)],
  ])("round-trips %s AES-CBC PKCS#7 payloads", (_name, key) => {
    const plaintext = Buffer.from('{"amount":"100.00","currency":"HKD"}', "utf8");
    const encrypted = aesCbcEncrypt(plaintext, key);

    expect(encrypted.iv).toHaveLength(16);
    expect(encrypted.ciphertext).not.toEqual(plaintext);
    expect(aesCbcDecrypt(encrypted.ciphertext, key, encrypted.iv)).toEqual(plaintext);
  });

  test("uses a fresh random IV for each encryption", () => {
    const plaintext = Buffer.from("same payload", "utf8");
    const key = Buffer.alloc(16, 3);

    const first = aesCbcEncrypt(plaintext, key);
    const second = aesCbcEncrypt(plaintext, key);

    expect(first.iv).toHaveLength(16);
    expect(second.iv).toHaveLength(16);
    expect(first.iv.equals(second.iv)).toBeFalse();
    expect(first.ciphertext.equals(second.ciphertext)).toBeFalse();
  });

  test("rejects IVs that are not exactly 16 bytes", () => {
    expect(() => aesCbcEncrypt(Buffer.from("payload"), Buffer.alloc(16), Buffer.alloc(15))).toThrow(
      "exactly 16 bytes",
    );
    expect(() => aesCbcDecrypt(Buffer.from("payload"), Buffer.alloc(16), Buffer.alloc(17))).toThrow(
      "exactly 16 bytes",
    );
  });

  test("signs and verifies the exact nonce and ciphertext byte sequence", () => {
    const nonce = Buffer.alloc(16, 4);
    const ciphertext = Buffer.from([1, 2, 3, 4, 5]);
    const signedBytes = Buffer.concat([nonce, ciphertext]);
    const signature = signRsaSha256(signedBytes, privateKeyPem);

    expect(verifyRsaSha256(signedBytes, signature, publicKeyPem)).toBeTrue();
    expect(
      verifyRsaSha256(
        Buffer.concat([nonce, Buffer.from([1, 2, 3, 4, 6])]),
        signature,
        publicKeyPem,
      ),
    ).toBeFalse();
    expect(
      verifyRsaSha256(Buffer.concat([Buffer.alloc(16, 5), ciphertext]), signature, publicKeyPem),
    ).toBeFalse();
    expect(
      verifyRsaSha256(
        signedBytes,
        Buffer.from(signature.map((byte, index) => (index === 0 ? byte ^ 1 : byte))),
        publicKeyPem,
      ),
    ).toBeFalse();
    expect(verifyRsaSha256(signedBytes, signature, otherPublicKeyPem)).toBeFalse();
  });

  test("builds an envelope with a signature over raw nonce and ciphertext bytes", () => {
    const aesKey = Buffer.alloc(16, 11);
    const plaintext = Buffer.from('{"service":"create_transaction"}', "utf8");
    const envelope = createCodRequestEnvelope({
      merchantId: "merchant-test",
      plaintext,
      aesKey,
      privateKey: privateKeyPem,
    });
    const nonce = decodeBase64Strict(envelope.nonce, "nonce");
    const ciphertext = decodeBase64Strict(envelope.message, "message");
    const tag = decodeBase64Strict(envelope.tag, "tag");

    expect(envelope.merchant_id).toBe("merchant-test");
    expect(envelope.cipher_suite).toBe("aes-128-cbc-pkcs7-with-rsa-sha256");
    expect(verifyRsaSha256(Buffer.concat([nonce, ciphertext]), tag, publicKeyPem)).toBeTrue();
    expect(aesCbcDecrypt(ciphertext, aesKey, nonce)).toEqual(plaintext);
  });

  test("verifies notification signatures against the original data string bytes", () => {
    const originalData = '{ "status": "SUCCESS", "message": "\\u55ae\\u64da" }';
    const tag = encodeBase64(signRsaSha256(Buffer.from(originalData, "utf8"), privateKeyPem));

    expect(verifyCodNotification(originalData, tag, publicKeyPem)).toBeTrue();
    expect(
      verifyCodNotification('{"status":"SUCCESS","message":"單據"}', tag, publicKeyPem),
    ).toBeFalse();
  });
});
