import { expect, test } from "bun:test";

import {
  deferralTimestampForDate,
  hongKongDatePlusDays,
  isDeferralDateAllowed,
  isFollowupDeferrable,
} from "./followupDeferral";

test("Hong Kong calendar dates do not drift with the host timezone", () => {
  const justAfterMidnightInHongKong = new Date("2026-12-21T16:30:00.000Z");
  expect(hongKongDatePlusDays(0, justAfterMidnightInHongKong)).toBe("2026-12-22");
  expect(hongKongDatePlusDays(1, justAfterMidnightInHongKong)).toBe("2026-12-23");

  const lateEveningInHongKong = new Date("2026-12-21T15:59:59.000Z");
  expect(hongKongDatePlusDays(0, lateEveningInHongKong)).toBe("2026-12-21");
  expect(hongKongDatePlusDays(30, lateEveningInHongKong)).toBe("2027-01-20");
});

test("accepts only calendar dates one to thirty days ahead in Hong Kong", () => {
  const now = new Date("2026-12-21T04:00:00.000Z");
  expect(isDeferralDateAllowed("2026-12-22", now)).toBe(true);
  expect(isDeferralDateAllowed("2027-01-20", now)).toBe(true);
  expect(isDeferralDateAllowed("2026-12-21", now)).toBe(false);
  expect(isDeferralDateAllowed("2027-01-21", now)).toBe(false);
  expect(isDeferralDateAllowed("2026-02-30", now)).toBe(false);
  expect(isDeferralDateAllowed("not-a-date", now)).toBe(false);
});

test("a deferral timestamp is 09:00 Hong Kong time and an invalid date has none", () => {
  expect(deferralTimestampForDate("2026-12-24")).toBe("2026-12-24T09:00:00+08:00");
  expect(deferralTimestampForDate("2026-12-32")).toBeNull();
});

test("only low or normal open follow-ups more than 24 hours from due are deferrable", () => {
  const now = new Date("2026-12-21T04:00:00.000Z");
  expect(isFollowupDeferrable({ priority: "normal", dueAt: null }, now)).toBe(true);
  expect(isFollowupDeferrable({ priority: "low", dueAt: null }, now)).toBe(true);
  expect(isFollowupDeferrable({ priority: "normal", dueAt: "2026-12-22T04:00:01.000Z" }, now)).toBe(
    true,
  );
  expect(isFollowupDeferrable({ priority: "normal", dueAt: "2026-12-22T04:00:00.000Z" }, now)).toBe(
    false,
  );
  expect(isFollowupDeferrable({ priority: "normal", dueAt: "2026-12-21T04:00:00.000Z" }, now)).toBe(
    false,
  );
  expect(isFollowupDeferrable({ priority: "high", dueAt: null }, now)).toBe(false);
  expect(isFollowupDeferrable({ priority: "urgent", dueAt: null }, now)).toBe(false);
  expect(isFollowupDeferrable({ priority: null, dueAt: null }, now)).toBe(false);
});
