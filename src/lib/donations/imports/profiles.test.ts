import { describe, expect, test } from "bun:test";

import {
  detectImportPlatform,
  normaliseProviderRef,
  parseAmountCents,
  parseDonationTimestamp,
  parseImportCurrency,
  parseImportRows,
  rowFingerprint,
} from "./profiles";

const giveAsiaMatrix = [
  [
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "Tax deduction detail",
  ],
  [
    "Time (in UTC)",
    "Donation",
    "Currency",
    "Boosting Cost",
    "Processing Cost",
    "Nett Donation",
    "Type",
    "ID",
    "Payment Platform",
    "Payout ID",
    "Payout Date",
    "Charity",
    "Recipient Campaign",
    "Recipient Campaign URL",
    "Platform",
    "Donor Name",
    "Donor Email",
    "Donor Phone",
    "Anonymous? (Y/N)",
    "Package summary",
    "名字",
    "地址",
    "Why I Gave",
  ],
  [
    "2026-10-05 15:51:01",
    "100.00",
    "HKD",
    "0.00",
    "1.50",
    "98.50",
    "RECURRING every 1 month(s) (HK Saving Cat And Dog Association 香港拯救貓狗協會)",
    "recur/3394937/BHYI0",
    "CHECKOUT",
    "See GIRO/TT payout",
    "",
    "HK Saving Cat And Dog Association 香港拯救貓狗協會",
    "",
    "",
    "hkscda.give.asia",
    "Liu Fu Ying",
    "fuyinglau11@gmail.com",
    "",
    "No",
    "",
    "",
    "",
    "",
  ],
  [
    "2026-10-04 08:10:00",
    "250.00",
    "HKD",
    "0.00",
    "3.75",
    "246.25",
    "ONE OFF",
    "oneoff/3394000/AAAAA",
    "CHECKOUT",
    "See GIRO/TT payout",
    "",
    "HK Saving Cat And Dog Association 香港拯救貓狗協會",
    "General Donation",
    "",
    "hkscda.give.asia",
    "Chan Tai Man",
    "chan@example.invalid",
    "+852 9123 4567",
    "No",
    "",
    "",
    "Flat 3, 12 Road, Hong Kong",
    "Because",
  ],
  ["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
];

const alipayMatrix = [
  [
    "Scheme ID",
    "Donor name",
    "Receipt header",
    "Phone",
    "Portal address",
    "Email address",
    "Donate Amount",
    "Time of Request",
    "Transaction ID",
  ],
  [
    "hkscda-org",
    "Yuen Siu Pak",
    "Yuen Siu Pak",
    "61989807",
    "Flat A, 19 Block, Sai Kung",
    "syw8899@example.invalid",
    "US$333 ",
    "2026-08-05T06:07:22.487Z",
    "2.02608E+27",
  ],
  [
    "hkscda-org",
    "Lo Yin Wing",
    "Lo Yin Wing",
    "95795728",
    '"15C Block 1, 2 Shaukeiwan Main Street East, HK"',
    "Loyinwing@example.invalid",
    '"US$1,000 "',
    "2026-08-05T03:54:27.274Z",
    "2.02608E+27",
  ],
];

describe("donation import profiles", () => {
  test("finds the platform from a header row that is not the first line", () => {
    expect(detectImportPlatform(giveAsiaMatrix)).toBe("give_asia");
    expect(detectImportPlatform(alipayMatrix)).toBe("alipay");
    expect(detectImportPlatform([["unrelated", "columns"]])).toBeNull();
  });

  test("reads Give Asia rows with the gross amount, UTC timestamp and unique id", () => {
    const rows = parseImportRows({ platform: "give_asia", matrix: giveAsiaMatrix });
    expect(rows).toHaveLength(2);
    const [first, second] = rows;
    expect(first).toMatchObject({
      ordinal: 1,
      donorEmail: "fuyinglau11@gmail.com",
      amountCents: 10_000,
      currency: "HKD",
      donationAt: "2026-10-05T15:51:01.000Z",
      providerRef: "recur/3394937/BHYI0",
      recurring: true,
      errors: [],
    });
    expect(second.donorAddress).toBe("Flat 3, 12 Road, Hong Kong");
    expect(second.recurring).toBe(false);
    expect(second.purposeLabel).toBe("General Donation");
  });

  test("keeps Alipay commas and drops its corrupted transaction reference", () => {
    const rows = parseImportRows({ platform: "alipay", matrix: alipayMatrix });
    expect(rows).toHaveLength(2);
    const [first, second] = rows;
    expect(first.amountCents).toBe(33_300);
    expect(first.currency).toBe("USD");
    expect(first.providerRef).toBeNull();
    expect(first.donorEmail).toBe("syw8899@example.invalid");
    expect(first.donationAt).toBe("2026-08-05T06:07:22.487Z");
    expect(second.amountCents).toBe(100_000);
    expect(second.donorAddress).toBe('"15C Block 1, 2 Shaukeiwan Main Street East, HK"');
  });

  test("rejects empty rows instead of importing them", () => {
    const rows = parseImportRows({ platform: "give_asia", matrix: giveAsiaMatrix });
    expect(rows.every((row) => row.donorEmail !== null)).toBe(true);
  });

  test("parses amounts with currency prefixes, thousands separators and spaces", () => {
    expect(parseAmountCents("US$333 ")).toBe(33_300);
    expect(parseAmountCents("US$1,000 ")).toBe(100_000);
    expect(parseAmountCents("100.00")).toBe(10_000);
    expect(parseAmountCents("0.005")).toBe(1);
    expect(parseAmountCents("abc")).toBeNull();
    expect(parseAmountCents("0")).toBeNull();
  });

  test("takes the currency from the declared column or the amount prefix", () => {
    expect(parseImportCurrency("100.00", "HKD")).toBe("HKD");
    expect(parseImportCurrency("US$333", null)).toBe("USD");
    expect(parseImportCurrency("100", "EUR")).toBeNull();
    expect(parseImportCurrency("100", null)).toBeNull();
  });

  test("normalises both timestamp shapes to ISO and rejects nonsense", () => {
    expect(parseDonationTimestamp("2026-10-05 15:51:01")).toBe("2026-10-05T15:51:01.000Z");
    expect(parseDonationTimestamp("2026-08-05T06:07:22.487Z")).toBe("2026-08-05T06:07:22.487Z");
    expect(parseDonationTimestamp("not a date")).toBeNull();
    expect(parseDonationTimestamp("")).toBeNull();
  });

  test("only trusts a provider reference that matches the platform's real id shape", () => {
    expect(normaliseProviderRef("recur/3394937/BHYI0", "give_asia")).toBe("recur/3394937/BHYI0");
    expect(normaliseProviderRef("oneoff/3394000/AAAAA", "give_asia")).toBe("oneoff/3394000/AAAAA");
    expect(normaliseProviderRef("3392183/7AEGO", "give_asia")).toBe("3392183/7AEGO");
    expect(normaliseProviderRef("not-an-id", "give_asia")).toBeNull();
    expect(normaliseProviderRef("2026080512345678901234", "alipay")).toBe("2026080512345678901234");
    expect(normaliseProviderRef("2.02608E+27", "alipay")).toBeNull();
    expect(normaliseProviderRef("123", "alipay")).toBeNull();
    expect(normaliseProviderRef(null, "alipay")).toBeNull();
  });

  test("fingerprints are stable per platform, email case and amount", () => {
    const base = {
      platform: "alipay" as const,
      donorEmail: "Donor@Example.invalid",
      amountCents: 33_300,
      donationAt: "2026-08-05T06:07:22.487Z",
    };
    expect(rowFingerprint(base)).toBe(
      rowFingerprint({ ...base, donorEmail: "donor@example.invalid" }),
    );
    expect(rowFingerprint(base)).not.toBe(rowFingerprint({ ...base, amountCents: 33_301 }));
    expect(rowFingerprint(base)).not.toBe(rowFingerprint({ ...base, platform: "give_asia" }));
  });
});
