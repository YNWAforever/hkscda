import { createHash, createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import process from "node:process";

import {
  decodeBase64Strict,
  getCodCipherSuite,
  parseRsaPrivateKey,
  parseRsaPublicKey,
  type CodCipherSuite,
} from "./cod-crypto.server";

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

// Environment values are copied by hand or through file encoders. Tolerate
// transport artifacts (wrapping quotes, line breaks, URL-safe alphabet or
// omitted padding) while keeping the strict decode authoritative.
function compactBase64Value(value: string) {
  const unquoted = value.replace(/^(['"])(.*)\1$/su, "$2");
  const compact = unquoted.replace(/\s+/gu, "");
  return compact || null;
}

function normalisedBase64Transport(value: string) {
  const compact = compactBase64Value(value);
  if (!compact) return null;
  const standard = compact.replace(/-/gu, "+").replace(/_/gu, "/");
  return standard + "=".repeat((4 - (standard.length % 4)) % 4);
}

function decodeCodBase64Env(name: string, label: string) {
  const transport = normalisedBase64Transport(required(name));
  if (!transport) throw new Error(`Missing required environment variable: ${name}`);
  return decodeBase64Strict(transport, label);
}

type CodConfigurationDetail = {
  configurationField: string;
  reason: string;
  decodedBytes?: number;
  inputChars?: number;
  inputIsHex?: boolean;
  decodedText?: boolean;
  decodedHex?: boolean;
};

const COD_CONFIGURATION_DETAIL = Symbol("codConfigurationDetail");

function withCodConfigurationDetail(message: string, detail: CodConfigurationDetail) {
  return Object.assign(new Error(message), { [COD_CONFIGURATION_DETAIL]: detail });
}

function decodeCodAesSecret() {
  const raw = required("COD_AES_SECRET_BASE64");
  const compact = compactBase64Value(raw);
  if (!compact) throw new Error("Missing required environment variable: COD_AES_SECRET_BASE64");
  const inputIsHex =
    (compact.length === 32 || compact.length === 64) && /^[0-9a-f]+$/iu.test(compact);
  let decoded: Buffer;
  try {
    decoded = decodeBase64Strict(normalisedBase64Transport(raw)!, "COD AES secret");
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const reason = error.message.endsWith("must be canonical base64")
      ? "non_canonical_base64"
      : error.message.endsWith("must be valid base64")
        ? "invalid_base64"
        : null;
    if (!reason) throw error;
    throw withCodConfigurationDetail(error.message, {
      configurationField: "COD_AES_SECRET_BASE64",
      reason,
      inputChars: compact.length,
      inputIsHex,
    });
  }
  if (decoded.length === 16 || decoded.length === 32) return decoded;

  // Another hand-off layer may already hold the Base64 text. Unwrap once only
  // when the inner value is valid and yields a supported key size.
  const innerText = decoded.toString("utf8");
  const decodedText = /^[\x20-\x7e]+$/u.test(innerText);
  if (/^[\x21-\x7e]+$/u.test(innerText)) {
    const innerTransport = normalisedBase64Transport(innerText);
    if (innerTransport) {
      try {
        const nested = decodeBase64Strict(innerTransport, "COD AES secret");
        if (nested.length === 16 || nested.length === 32) return nested;
      } catch {
        // Report the outer decoded length below.
      }
    }
  }
  throw withCodConfigurationDetail(
    `COD AES key must be exactly 16 or 32 bytes (decoded ${decoded.length} bytes, input ${compact.length} chars)`,
    {
      configurationField: "COD_AES_SECRET_BASE64",
      reason: "invalid_aes_key_length",
      decodedBytes: decoded.length,
      inputChars: compact.length,
      inputIsHex,
      decodedText,
      decodedHex:
        (decoded.length === 32 || decoded.length === 64) && /^[0-9a-f]+$/iu.test(innerText),
    },
  );
}

function decodeCodPemEnv(name: string, label: string) {
  const text = decodeCodBase64Env(name, label).toString("utf8");

  if (!text.includes("-----BEGIN ")) {
    if (/^[\x21-\x7e]+$/u.test(text)) {
      const innerTransport = normalisedBase64Transport(text);
      if (innerTransport) {
        try {
          const nested = decodeBase64Strict(innerTransport, label);
          const nestedText = nested.toString("utf8");
          if (nestedText.includes("-----BEGIN ")) return nestedText;
        } catch {
          // Keep the parsed text so the PEM validation reports the failure.
        }
      }
    }
  }
  return text;
}

const PAYPAL_WEBHOOK_FIELDS = [
  "PAYPAL_CLIENT_ID",
  "PAYPAL_CLIENT_SECRET",
  "PAYPAL_WEBHOOK_ID",
] as const;

export function getPayPalWebhookConfigurationErrorField(
  env: NodeJS.ProcessEnv = process.env,
): (typeof PAYPAL_WEBHOOK_FIELDS)[number] | null {
  return PAYPAL_WEBHOOK_FIELDS.find((field) => !env[field]?.trim()) ?? null;
}

// The receipt bucket name is not a secret. Keep it separate so callers that
// only need the bucket (PDF upload/remove) don't have to load the service-role
// key — which keeps that code path testable without production secrets.
export function getReceiptBucket() {
  return process.env.SUPABASE_RECEIPT_BUCKET ?? "receipts";
}

export function getSupabaseServerConfig() {
  return {
    url: process.env.SUPABASE_URL ?? required("VITE_SUPABASE_URL"),
    serviceRoleKey: required("SUPABASE_SERVICE_ROLE_KEY"),
    receiptBucket: getReceiptBucket(),
  };
}

export function getStripeConfig() {
  return {
    secretKey: required("STRIPE_SECRET_KEY"),
    webhookSecret: required("STRIPE_WEBHOOK_SECRET"),
  };
}

export function getPayPalConfig() {
  return {
    clientId: required("PAYPAL_CLIENT_ID"),
    clientSecret: required("PAYPAL_CLIENT_SECRET"),
    apiBase: process.env.PAYPAL_API_BASE?.trim() || "https://api-m.sandbox.paypal.com",
    webhookId: process.env.PAYPAL_WEBHOOK_ID?.trim() || undefined,
  };
}

const SOEPAY_API_BASES = {
  demo: "https://api.spectra.team/",
  production: "https://api.soepay.com/",
} as const;

export type SoepayEnvironment = keyof typeof SOEPAY_API_BASES;

export type SoepayConfig = {
  environment: SoepayEnvironment;
  apiBase: (typeof SOEPAY_API_BASES)[SoepayEnvironment];
  apiToken: string;
  apiUserId: string;
};

export class SoepayConfigurationError extends Error {
  constructor(
    public readonly configurationField: string,
    message = `Missing required environment variable: ${configurationField}`,
  ) {
    super(message);
    this.name = "SoepayConfigurationError";
  }
}

function requiredSoepaySetting(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new SoepayConfigurationError(name);
  return value;
}

function soepayEnvironmentValue() {
  return (
    process.env.SOEPAY_ENV?.trim()
      .replace(/^(['"])(.*)\1$/su, "$2")
      .trim()
      .toLowerCase() ?? ""
  );
}

function isProductionDeployment() {
  return process.env.VERCEL_ENV?.trim().toLowerCase() === "production";
}

export function getSoepayConfig(): SoepayConfig {
  const candidate = soepayEnvironmentValue();
  if (!candidate) throw new SoepayConfigurationError("SOEPAY_ENV");
  if (candidate !== "demo" && candidate !== "production") {
    throw new SoepayConfigurationError("SOEPAY_ENV", "SOEPAY_ENV must be demo or production");
  }
  if (isProductionDeployment() && candidate !== "production") {
    throw new SoepayConfigurationError(
      "SOEPAY_ENV",
      "SOEPAY_ENV must be production in a production deployment",
    );
  }
  const environment: SoepayEnvironment = candidate;
  return {
    environment,
    apiBase: SOEPAY_API_BASES[environment],
    apiToken: requiredSoepaySetting("SOEPAY_API_TOKEN"),
    apiUserId: requiredSoepaySetting("SOEPAY_API_USER_ID"),
  };
}

export function getSoepayWebhookSecret(): string | undefined {
  const value = process.env.SOEPAY_WEBHOOK_HASH_KEY?.trim();
  if (!value) return undefined;
  if (isProductionDeployment() && soepayEnvironmentValue() !== "production") return undefined;
  return value;
}

export interface CodNotificationConfig {
  environment: "sandbox" | "production";
  merchantId: string;
  segmentId: string;
  notificationPublicKey: ReturnType<typeof parseRsaPublicKey>;
}

export interface CodConfig extends CodNotificationConfig {
  aesKey: Buffer;
  privateKey: ReturnType<typeof parseRsaPrivateKey>;
  apiBase: "https://aqs-api.sandbox-codpayment.com" | "https://aqs-api.codpayment.com";
  cipherSuite: CodCipherSuite;
}

function getCodEnvironment(): "sandbox" | "production" {
  const candidate = required("COD_ENV")
    .replace(/^(['"])(.*)\1$/su, "$2")
    .trim()
    .toLowerCase();
  if (candidate !== "sandbox" && candidate !== "production") {
    throw new Error("COD_ENV must be sandbox or production");
  }
  return candidate;
}

// Inbound notifications are verified with the COD notification public key and
// matched against merchant/segment identifiers only; outbound COD calls
// additionally need the merchant AES secret and private key.
export function getCodWebhookConfig(): CodNotificationConfig {
  const environment = getCodEnvironment();
  const merchantId = required("COD_MERCHANT_ID");
  const segmentId = required("COD_SEGMENT_ID");
  const notificationPublicKeyPem = decodeCodPemEnv(
    "COD_NOTIFICATION_PUBLIC_KEY_BASE64",
    "COD notification public key",
  );

  return {
    environment,
    merchantId,
    segmentId,
    notificationPublicKey: parseRsaPublicKey(notificationPublicKeyPem),
  };
}

export function getCodConfig(): CodConfig {
  const notificationConfig = getCodWebhookConfig();
  const aesKey = decodeCodAesSecret();
  const privateKeyPem = decodeCodPemEnv("COD_PRIVATE_KEY_BASE64", "COD private key");

  return {
    ...notificationConfig,
    aesKey,
    privateKey: parseRsaPrivateKey(privateKeyPem),
    apiBase:
      notificationConfig.environment === "sandbox"
        ? "https://aqs-api.sandbox-codpayment.com"
        : "https://aqs-api.codpayment.com",
    cipherSuite: getCodCipherSuite(aesKey),
  };
}

export function getEmailConfig() {
  return {
    resendApiKey: process.env.RESEND_API_KEY?.trim() || undefined,
    from: process.env.DONATION_EMAIL_FROM ?? "HKSCDA <noreply@hkscda.com>",
    replyTo: process.env.DONATION_REPLY_TO ?? "info@hkscda.com",
    notificationEmail: process.env.NOTIFICATION_EMAIL ?? "info@hkscda.com",
  };
}

export function getReceiptConfig() {
  return {
    charityName: process.env.RECEIPT_CHARITY_NAME ?? "香港拯救貓狗協會有限公司",
    fileNo: process.env.RECEIPT_FILE_NO ?? "91/14493",
    signatoryName: process.env.RECEIPT_SIGNATORY_NAME ?? "Linda Tse",
  };
}

const COD_CONFIGURATION_FIELDS = [
  "COD_ENV",
  "COD_MERCHANT_ID",
  "COD_SEGMENT_ID",
  "COD_AES_SECRET_BASE64",
  "COD_PRIVATE_KEY_BASE64",
  "COD_NOTIFICATION_PUBLIC_KEY_BASE64",
] as const;

const COD_CONFIGURATION_ERRORS: Record<string, { configurationField: string; reason: string }> = {
  "COD_ENV must be sandbox or production": {
    configurationField: "COD_ENV",
    reason: "invalid_environment",
  },
  "COD private key must be valid base64": {
    configurationField: "COD_PRIVATE_KEY_BASE64",
    reason: "invalid_base64",
  },
  "COD private key must be canonical base64": {
    configurationField: "COD_PRIVATE_KEY_BASE64",
    reason: "non_canonical_base64",
  },
  "COD private key must be a valid RSA PEM": {
    configurationField: "COD_PRIVATE_KEY_BASE64",
    reason: "invalid_private_key_pem",
  },
  "COD notification public key must be valid base64": {
    configurationField: "COD_NOTIFICATION_PUBLIC_KEY_BASE64",
    reason: "invalid_base64",
  },
  "COD notification public key must be canonical base64": {
    configurationField: "COD_NOTIFICATION_PUBLIC_KEY_BASE64",
    reason: "non_canonical_base64",
  },
  "COD notification public key must be a valid RSA PEM": {
    configurationField: "COD_NOTIFICATION_PUBLIC_KEY_BASE64",
    reason: "invalid_notification_key_pem",
  },
};

const COD_AES_LENGTH_ERROR =
  /^COD AES key must be exactly 16 or 32 bytes(?: \(decoded (\d+) bytes(?:, input (\d+) chars)?\))?$/u;
const COD_BASE64_INPUT_ERROR =
  /^COD AES secret must be (valid|canonical) base64(?: \(input (\d+) chars\))?$/u;

export type CodConfigurationDiagnostic = {
  configurationField: string | null;
  reason: string | null;
  decodedBytes: number | null;
  inputChars: number | null;
  inputIsHex: boolean | null;
  decodedText: boolean | null;
  decodedHex: boolean | null;
};

function emptyCodConfigurationDiagnostic(): CodConfigurationDiagnostic {
  return {
    configurationField: null,
    reason: null,
    decodedBytes: null,
    inputChars: null,
    inputIsHex: null,
    decodedText: null,
    decodedHex: null,
  };
}

/**
 * Only allowlisted field names and reason codes may leave a failed
 * configuration check. Never include raw environment values.
 */
export function getCodConfigurationDiagnostics(error: unknown): CodConfigurationDiagnostic {
  if (!(error instanceof Error)) return emptyCodConfigurationDiagnostic();
  const detail = (error as { [COD_CONFIGURATION_DETAIL]?: CodConfigurationDetail })[
    COD_CONFIGURATION_DETAIL
  ];
  if (detail) {
    return {
      configurationField: detail.configurationField,
      reason: detail.reason,
      decodedBytes: detail.decodedBytes ?? null,
      inputChars: detail.inputChars ?? null,
      inputIsHex: detail.inputIsHex ?? null,
      decodedText: detail.decodedText ?? null,
      decodedHex: detail.decodedHex ?? null,
    };
  }
  const message = error.message;
  const missing = /^Missing required environment variable: (COD_[A-Z0-9_]+)$/u.exec(message);
  if (missing && (COD_CONFIGURATION_FIELDS as readonly string[]).includes(missing[1])) {
    return {
      ...emptyCodConfigurationDiagnostic(),
      configurationField: missing[1],
      reason: "missing",
    };
  }
  const aesInput = COD_BASE64_INPUT_ERROR.exec(message);
  if (aesInput) {
    return {
      ...emptyCodConfigurationDiagnostic(),
      configurationField: "COD_AES_SECRET_BASE64",
      reason: aesInput[1] === "valid" ? "invalid_base64" : "non_canonical_base64",
      inputChars: aesInput[2] ? Number(aesInput[2]) : null,
    };
  }
  const aesLength = COD_AES_LENGTH_ERROR.exec(message);
  if (aesLength) {
    return {
      ...emptyCodConfigurationDiagnostic(),
      configurationField: "COD_AES_SECRET_BASE64",
      reason: "invalid_aes_key_length",
      decodedBytes: aesLength[1] ? Number(aesLength[1]) : null,
      inputChars: aesLength[2] ? Number(aesLength[2]) : null,
    };
  }
  const known = COD_CONFIGURATION_ERRORS[message];
  if (known) {
    return { ...emptyCodConfigurationDiagnostic(), ...known };
  }
  return emptyCodConfigurationDiagnostic();
}

/** Only allowlisted field names may leave a failed configuration check. */
export function getCodConfigurationErrorField(error: unknown): string | null {
  return getCodConfigurationDiagnostics(error).configurationField;
}

export type CodKeyMaterialDescription = {
  state: "missing" | "invalid_base64" | "encoded";
  inputChars: number | null;
  decodedBytes: number | null;
  inputHex: boolean | null;
  decodedHexText: boolean | null;
  kind: string | null;
  rsaBits: number | null;
  spkiSha256: string | null;
};

function publicSpkiSha256(key: KeyObject): string | null {
  try {
    const publicKey = key.type === "private" ? createPublicKey(key) : key;
    return createHash("sha256")
      .update(publicKey.export({ type: "spki", format: "der" }))
      .digest("hex");
  } catch {
    return null;
  }
}

function describeCodKeyMaterialValue(raw: string | undefined): CodKeyMaterialDescription {
  const empty: CodKeyMaterialDescription = {
    state: "missing",
    inputChars: null,
    decodedBytes: null,
    inputHex: null,
    decodedHexText: null,
    kind: null,
    rsaBits: null,
    spkiSha256: null,
  };
  if (!raw?.trim()) return empty;
  const compact = compactBase64Value(raw);
  if (!compact) return empty;
  const inputHex =
    (compact.length === 32 || compact.length === 64) && /^[0-9a-f]+$/iu.test(compact);
  const transport = normalisedBase64Transport(raw);
  if (!transport) return empty;

  let decoded: Buffer;
  try {
    decoded = decodeBase64Strict(transport, "COD key material");
  } catch {
    return { ...empty, state: "invalid_base64", inputChars: compact.length, inputHex };
  }

  const base: CodKeyMaterialDescription = {
    state: "encoded",
    inputChars: compact.length,
    decodedBytes: decoded.length,
    inputHex,
    decodedHexText: false,
    kind: "binary",
    rsaBits: null,
    spkiSha256: null,
  };
  const text = decoded.toString("utf8");
  const printable = /^[\x20-\x7e]+$/u.test(text);
  const decodedHexText =
    printable && (decoded.length === 32 || decoded.length === 64) && /^[0-9a-f]+$/iu.test(text);
  if (decodedHexText) base.decodedHexText = true;

  if (decoded.length === 16 || decoded.length === 32) {
    return { ...base, kind: `aes_${decoded.length * 8}_byte_candidate` };
  }

  const withKey = (kind: string, key: KeyObject): CodKeyMaterialDescription => ({
    ...base,
    kind,
    rsaBits: key.asymmetricKeyDetails?.modulusLength ?? null,
    spkiSha256: publicSpkiSha256(key),
  });

  if (/-----BEGIN (?:RSA )?PRIVATE KEY-----/u.test(text)) {
    try {
      return withKey("rsa_private_key_pem", createPrivateKey(text));
    } catch {
      // Classify below.
    }
  }
  if (/-----BEGIN (?:RSA )?PUBLIC KEY-----/u.test(text)) {
    try {
      return withKey("rsa_public_key_pem", createPublicKey(text));
    } catch {
      // Classify below.
    }
  }
  if (decoded[0] === 0x30) {
    try {
      return withKey(
        "rsa_public_key_der",
        createPublicKey({ key: decoded, format: "der", type: "spki" }),
      );
    } catch {
      // Try private key encodings.
    }
    try {
      return withKey(
        "rsa_private_key_der",
        createPrivateKey({ key: decoded, format: "der", type: "pkcs8" }),
      );
    } catch {
      // Try PKCS#1.
    }
    try {
      return withKey(
        "rsa_private_key_der",
        createPrivateKey({ key: decoded, format: "der", type: "pkcs1" }),
      );
    } catch {
      // Fall through to text/binary classification.
    }
  }
  if (printable) {
    if (decodedHexText) {
      return { ...base, kind: `printable_hex_${decoded.length}_chars` };
    }
    const inner = normalisedBase64Transport(text);
    if (inner) {
      try {
        const nested = decodeBase64Strict(inner, "COD key material");
        return {
          ...base,
          kind:
            nested.length === 16 || nested.length === 32
              ? `nested_aes_${nested.length * 8}_byte_candidate`
              : "printable_base64_text",
        };
      } catch {
        // Plain printable text.
      }
    }
    return {
      ...base,
      kind: inputHex ? `printable_hex_${compact.length}_chars` : "printable_text",
    };
  }
  return base;
}

/**
 * Safe operational summary of COD key material: encoding shape, key type/size
 * and public-key fingerprint only. Never emits environment values or decoded
 * secret bytes.
 */
export function describeCodKeyMaterial(env: NodeJS.ProcessEnv = process.env) {
  return {
    COD_AES_SECRET_BASE64: describeCodKeyMaterialValue(env.COD_AES_SECRET_BASE64),
    COD_PRIVATE_KEY_BASE64: describeCodKeyMaterialValue(env.COD_PRIVATE_KEY_BASE64),
    COD_NOTIFICATION_PUBLIC_KEY_BASE64: describeCodKeyMaterialValue(
      env.COD_NOTIFICATION_PUBLIC_KEY_BASE64,
    ),
  };
}
