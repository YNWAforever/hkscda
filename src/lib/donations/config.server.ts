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

export interface CodConfig {
  environment: "sandbox" | "production";
  merchantId: string;
  segmentId: string;
  aesKey: Buffer;
  privateKey: ReturnType<typeof parseRsaPrivateKey>;
  notificationPublicKey: ReturnType<typeof parseRsaPublicKey>;
  apiBase: "https://aqs-api.sandbox-codpayment.com" | "https://aqs-api.codpayment.com";
  cipherSuite: CodCipherSuite;
}

export function getCodConfig(): CodConfig {
  const candidate = required("COD_ENV")
    .replace(/^(['"])(.*)\1$/su, "$2")
    .trim()
    .toLowerCase();
  if (candidate !== "sandbox" && candidate !== "production") {
    throw new Error("COD_ENV must be sandbox or production");
  }
  const environment: "sandbox" | "production" = candidate;

  const aesKey = decodeBase64Strict(required("COD_AES_SECRET_BASE64"), "COD AES secret");
  const privateKeyPem = decodeBase64Strict(
    required("COD_PRIVATE_KEY_BASE64"),
    "COD private key",
  ).toString("utf8");
  const notificationPublicKeyPem = decodeBase64Strict(
    required("COD_NOTIFICATION_PUBLIC_KEY_BASE64"),
    "COD notification public key",
  ).toString("utf8");

  return {
    environment,
    merchantId: required("COD_MERCHANT_ID"),
    segmentId: required("COD_SEGMENT_ID"),
    aesKey,
    privateKey: parseRsaPrivateKey(privateKeyPem),
    notificationPublicKey: parseRsaPublicKey(notificationPublicKeyPem),
    apiBase:
      environment === "sandbox"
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

/** Only allowlisted field names may leave a failed configuration check. */
export function getCodConfigurationErrorField(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  const message = error.message;
  const fields = [
    "COD_ENV",
    "COD_MERCHANT_ID",
    "COD_SEGMENT_ID",
    "COD_AES_SECRET_BASE64",
    "COD_PRIVATE_KEY_BASE64",
    "COD_NOTIFICATION_PUBLIC_KEY_BASE64",
  ];
  for (const field of fields) {
    if (message === `Missing required environment variable: ${field}`) return field;
  }
  if (message === "COD_ENV must be sandbox or production") return "COD_ENV";
  const knownErrors: Record<string, string[]> = {
    COD_AES_SECRET_BASE64: [
      "COD AES secret must be valid base64",
      "COD AES secret must be canonical base64",
      "COD AES key must be exactly 16 or 32 bytes",
    ],
    COD_PRIVATE_KEY_BASE64: [
      "COD private key must be valid base64",
      "COD private key must be canonical base64",
      "COD private key must be a valid RSA PEM",
    ],
    COD_NOTIFICATION_PUBLIC_KEY_BASE64: [
      "COD notification public key must be valid base64",
      "COD notification public key must be canonical base64",
      "COD notification public key must be a valid RSA PEM",
    ],
  };
  return (
    Object.entries(knownErrors).find(([, messages]) => messages.includes(message))?.[0] ?? null
  );
}
