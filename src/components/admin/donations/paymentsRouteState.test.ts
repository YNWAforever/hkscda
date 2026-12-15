import { describe, expect, test } from "bun:test";

import {
  PAYMENT_FILTER_DEFAULTS,
  PAYMENTS_ROUTE,
  type PaymentUiFilters,
} from "./paymentsRouteState";

describe("payments URL state", () => {
  test("ignores malformed or out-of-range URL values", () => {
    const params = new URLSearchParams({
      pstatus: "bogus",
      pprovider: "bogus",
      pfrom: "2026-13-99x",
      pto: "not-a-date",
      psort: "bogus",
      pdir: "sideways",
      psize: "999",
      ppage: "-4",
    });
    expect(PAYMENTS_ROUTE.read(params, PAYMENT_FILTER_DEFAULTS)).toEqual({
      filters: PAYMENT_FILTER_DEFAULTS,
      page: 1,
    });
  });

  test("round-trips valid filters, sorting, page size and page", () => {
    const filters: PaymentUiFilters = {
      status: "pending",
      provider: "fps",
      createdFrom: "2026-11-01",
      createdTo: "2026-12-16",
      sort: "amount_cents",
      direction: "asc",
      pageSize: 50,
    };
    const params = new URLSearchParams({
      section: "payments",
      q: "secret donor name",
      archived: "false",
      status: "all",
      page: "1",
    });
    PAYMENTS_ROUTE.write(params, filters, 2);
    expect(params.get("q")).toBeNull();
    expect(params.get("status")).toBeNull();
    expect(params.get("page")).toBeNull();
    expect(params.get("section")).toBe("payments");
    expect(PAYMENTS_ROUTE.read(params, PAYMENT_FILTER_DEFAULTS)).toEqual({ filters, page: 2 });
  });

  test("omits default values so a clean payments URL stays short", () => {
    const params = new URLSearchParams("section=payments&pstatus=pending&ppage=3");
    PAYMENTS_ROUTE.write(params, PAYMENT_FILTER_DEFAULTS, 1);
    expect(params.toString()).toBe("section=payments");
  });
});
