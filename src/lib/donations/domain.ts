import { z } from "zod";

import { donationAttributionSchema } from "./attribution";
import {
  donationLanguages,
  donationMethods,
  donationPurposes,
  type CheckoutExperience,
  type OnlinePaymentProvider,
  type PaymentProvider,
} from "./contracts";

export { donationLanguages, donationMethods, donationPurposes } from "./contracts";
export type {
  CheckoutExperience,
  DonationLanguage,
  DonationMethod,
  DonationPurpose,
  OnlinePaymentProvider,
  PaymentProvider,
} from "./contracts";
export type ConsentChannel = "email" | "whatsapp";
export type ConsentStatus = "opt_in" | "opt_out";

const optionalTrimmed = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
  });

export const donationRequestSchema = z.object({
  idempotencyKey: z.string().uuid(),
  amountCents: z.number().int().min(1000).max(1_000_000),
  currency: z.literal("HKD"),
  purpose: z.enum(donationPurposes),
  customPurpose: z
    .string()
    .max(200)
    .refine((value) => !/\p{Cc}/u.test(value), "Custom purpose contains control characters")
    .transform((value) => value.trim())
    .optional()
    .transform((value) => value || undefined),
  method: z.enum(donationMethods),
  expectedConfigVersion: z.number().int().positive(),
  checkoutExperience: z.enum(["wap", "desktop_qr"]).default("desktop_qr"),
  receiptRequested: z.boolean(),
  donor: z.object({
    name: z.string().trim().min(1).max(120),
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((email) => email.toLowerCase()),
    // resolve_public_supporter_identity refuses a phone over 40 characters with 22023,
    // which reached the donor as a 500 after the checkout had been admitted.
    phone: optionalTrimmed.pipe(z.string().max(40).optional()),
    language: z.enum(donationLanguages),
  }),
  consents: z.object({
    email: z.boolean(),
    whatsapp: z.boolean(),
  }),
  attribution: donationAttributionSchema.optional(),
});

export type DonationRequest = z.infer<typeof donationRequestSchema>;

export function createManualPaymentReference(donationId: string) {
  const compact = donationId
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 8)
    .toUpperCase();
  return `HKSCDA-${compact}`;
}

export function isReceiptEligible(input: { amountCents: number; receiptRequested: boolean }) {
  return input.receiptRequested && Number.isSafeInteger(input.amountCents) && input.amountCents > 0;
}

export function formatReceiptNumber(year: number, sequence: number) {
  return `HKSCDA-${year}-${String(sequence).padStart(6, "0")}`;
}

export function buildConsentRows(input: {
  supporterId: string;
  source: string;
  timestamp: string;
  consents: DonationRequest["consents"];
}) {
  return (["email", "whatsapp"] as const).map((channel) => ({
    supporter_id: input.supporterId,
    channel,
    status: input.consents[channel] ? "opt_in" : "opt_out",
    source: input.source,
    timestamp: input.timestamp,
  }));
}

export function centsToHkd(amountCents: number) {
  // Render the exact charged amount. Whole-dollar gifts show no decimals
  // (HK$100); fractional gifts show cents (HK$100.50) so the figure on a tax
  // receipt always matches what the donor was actually charged.
  const hasCents = amountCents % 100 !== 0;
  return new Intl.NumberFormat("zh-HK", {
    style: "currency",
    currency: "HKD",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amountCents / 100);
}
