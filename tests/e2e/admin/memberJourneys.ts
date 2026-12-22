import { expect } from "bun:test";
import type { Page } from "playwright";

import { ACCOUNTS, type FakeSupabase } from "./fakeSupabase";

async function checkWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}

export async function checkSupporterJourney(
  page: Page,
  fake: FakeSupabase,
  app: string,
  width: number,
) {
  await page.setViewportSize({ width, height: 844 });
  const english = width === 390;
  const locale = (zh: string, en: string) => (english ? en : zh);
  const receiptNo = "TEST-2026-000001";
  const createdAt = "2026-12-31T16:30:00Z";
  const challengeId = crypto.randomUUID();
  let reads = 0;
  let preferences = 0;
  let downloads = 0;
  await page.route("**/api/supporter/recovery", async (route) => {
    expect(route.request().postDataJSON().email).toBe(ACCOUNTS.member!.email);
    await route.fulfill({ json: { challengeId } });
  });
  await page.route("**/api/supporter/recovery/verify", async (route) => {
    expect(route.request().postDataJSON().challengeId).toBe(challengeId);
    await route.fulfill({ json: fake.memberSession() });
  });
  await page.route("**/api/supporter/records", async (route) => {
    if (++reads === 1) return route.fulfill({ status: 503, json: {} });
    await route.fulfill({
      json: {
        adoption: [{ id: "application", createdAt, updatedAt: createdAt }],
        sponsorship: [{ id: "pledge", createdAt, amountCents: 30000, status: "needs_followup" }],
        donations: [{ id: "gift", createdAt, amountCents: 20000, status: "succeeded" }],
        receipts: [
          {
            id: "receipt",
            receiptNo,
            issuedAt: createdAt,
            totalAmountCents: 20000,
            downloadable: true,
          },
        ],
        marketingEmail: "opt_out",
      },
    });
  });
  await page.route("**/api/supporter/preferences", async (route) => {
    const status = route.request().postDataJSON().marketingEmail;
    expect(status).toBe(preferences++ === 0 ? "opt_in" : "opt_out");
    await route.fulfill({ json: { status, changed: true } });
  });
  await page.route("**/api/supporter/receipts/receipt", async (route) => {
    if (++downloads === 1) return route.fulfill({ json: {} });
    await route.fulfill({ json: { url: `${app}/fixture-receipt.pdf` } });
  });
  await page.route("**/fixture-receipt.pdf", (route) =>
    route.fulfill({
      headers: { "content-disposition": 'attachment; filename="test-receipt.pdf"' },
      contentType: "application/pdf",
      body: "%PDF-1.4\n%%EOF",
    }),
  );
  await page.goto(`${app}/supporter${english ? "?lang=en" : ""}`);
  const main = page.locator("main").filter({ has: page.locator('input[type="email"]') });
  await main
    .getByLabel(locale("電郵地址", "Email address"), { exact: true })
    .fill(ACCOUNTS.member!.email);
  await main.getByRole("button", { name: locale("取得登入電郵", "Send sign-in email") }).click();
  await page
    .getByLabel(locale("電郵驗證碼", "Email verification code"), { exact: true })
    .fill("123456");
  await page.getByRole("button", { name: locale("驗證並繼續", "Verify and continue") }).click();
  await page.getByRole("button", { name: locale("重新載入紀錄", "Reload records") }).click();
  const portal = page.getByRole("region", { name: locale("我的紀錄", "My records"), exact: true });
  await portal.getByText(locale("需要跟進", "Follow-up needed"), { exact: true }).waitFor();
  await portal.getByText(locale("已收到捐款", "Payment received"), { exact: true }).waitFor();
  expect(await portal.innerText()).toContain("2027");
  expect(await portal.innerText()).toContain(receiptNo);
  await checkWidth(page);
  await portal
    .getByRole("button", {
      name: locale("同意接收推廣電郵", "Subscribe to marketing emails"),
      exact: true,
    })
    .click();
  await portal.getByText(locale("已儲存通訊偏好。", "Preferences saved.")).waitFor();
  await portal
    .getByRole("button", {
      name: locale("停止接收推廣電郵", "Unsubscribe from marketing emails"),
      exact: true,
    })
    .click();
  await portal.getByText(locale("已退出", "Unsubscribed"), { exact: true }).waitFor();
  const download = portal.getByRole("button", { name: locale("下載收條", "Download receipt") });
  await download.click();
  await portal
    .getByRole("alert")
    .filter({ hasText: /收條暫時|could not download/ })
    .waitFor();
  const file = page.waitForEvent("download");
  await download.click();
  expect((await file).suggestedFilename()).toBe("test-receipt.pdf");
  await portal.getByRole("button", { name: locale("退出", "Sign out"), exact: true }).click();
  await main.getByRole("button", { name: locale("取得登入電郵", "Send sign-in email") }).waitFor();
  expect(await page.getByText(receiptNo, { exact: false }).count()).toBe(0);
  expect([reads, preferences, downloads]).toEqual([2, 2, 2]);
}

export async function checkVolunteerJourney(
  page: Page,
  fake: FakeSupabase,
  app: string,
  width: number,
) {
  await page.setViewportSize({ width, height: 844 });
  const activityId = crypto.randomUUID();
  const termsId = crypto.randomUUID();
  const activity = {
    id: activityId,
    title: "測試義工場次",
    location: "測試中心",
    starts_at: "2099-05-01T02:00:00Z",
    ends_at: "2099-05-01T04:00:00Z",
    capacity: 10,
    shelter: "dog",
    policy_version_id: crypto.randomUUID(),
    policy: {
      eligibility: { allowed_tiers: ["regular"] },
      roles: [{ key: "volunteer", label: "義工" }],
      remarks: {
        allow_free_text: true,
        label: "備註",
        required: false,
        options: [],
        max_length: 250,
      },
      terms: { version_id: termsId },
    },
  };
  const registration = {
    id: crypto.randomUUID(),
    activity_id: activityId,
    status: "approved",
    attendance_status: "not_marked",
    activity,
    actions: { cancel: true, cancel_reason: null },
  };
  let profile = "";
  let booked = false;
  let failRead = true;
  const writes: string[] = [];
  fake.respond("POST /auth/v1/otp", () => Response.json({}));
  fake.respond("POST /auth/v1/verify", () => Response.json(fake.memberSession()));
  await page.route("**/api/volunteer/policy*", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (route.request().method() === "POST") {
      const { command } = route.request().postDataJSON();
      if (command.action === "availability")
        return route.fulfill({ json: { allowed: true, remaining: 9 } });
      writes.push(command.action);
      if (command.action === "claim") {
        profile = "pending";
        return route.fulfill({ json: { kind: "claimed" } });
      }
      expect(command.activity_id).toBe(activityId);
      if (command.action === "book") {
        expect(command.accept_terms).toBe(true);
        expect(command.terms_version_id).toBe(termsId);
        booked = true;
        return route.fulfill({ json: { kind: "booked", status: "approved" } });
      }
      expect(command.action).toBe("cancel");
      booked = false;
      return route.fulfill({ json: { kind: "cancelled" } });
    }
    if (params.get("view") === "me") {
      if (failRead) {
        failRead = false;
        return route.fulfill({ status: 503, json: {} });
      }
      const historyPage = Number(params.get("history_page"));
      const past = {
        ...registration,
        id: `history-${historyPage}`,
        activity_id: `past-${historyPage}`,
        activity: {
          ...activity,
          title: `過往場次 ${historyPage}`,
          starts_at: "2020-01-01T02:00:00Z",
          ends_at: "2020-01-01T04:00:00Z",
        },
      };
      return route.fulfill({
        json: {
          profile: profile
            ? { id: "profile", display_name: "測試義工", tier: "regular", status: profile }
            : null,
          registrations: booked ? [registration, past] : [past],
          upcoming_page: 1,
          upcoming_total: booked ? 1 : 0,
          history_page: historyPage,
          history_total: 2,
          page_size: 1,
        },
      });
    }
    if (params.get("view") === "terms") {
      return route.fulfill({
        json: { terms: [{ id: termsId, body: "測試義工條款", published_at: "2026-01-01" }] },
      });
    }
    return route.fulfill({ json: { sessions: [activity], has_more: false } });
  });
  await page.goto(`${app}/volunteer`);
  const centre = page.locator("#volunteer-centre");
  await centre.getByLabel("電郵地址", { exact: true }).fill(ACCOUNTS.member!.email);
  await centre.getByRole("button", { name: "取得登入電郵" }).click();
  await centre.getByLabel("電郵驗證碼", { exact: true }).fill("123456");
  await centre.getByRole("button", { name: "驗證並登入" }).click();
  await centre.getByRole("button", { name: "重新載入義工紀錄" }).click();
  await centre.getByLabel("姓名", { exact: true }).fill("測試義工");
  await centre.getByLabel("出生日期", { exact: true }).fill("1995-03-04");
  await centre.getByRole("button", { name: "提交核實" }).click();
  await centre.getByText("資料已收到，待職員核實").waitFor();
  profile = "active";
  await centre.getByRole("button", { name: "查看最新核實狀態" }).click();
  await centre.getByText("恆常義工 · 身份已核實").waitFor();
  const search = centre.getByRole("searchbox", { name: "搜尋場次" });
  const filtered = page.waitForResponse(
    (response) => new URL(response.url()).searchParams.get("query") === "測試",
  );
  await search.fill("測試");
  await filtered;
  await centre.locator(`[data-session-id="${activityId}"]`).click();
  const confirm = centre.getByRole("button", { name: "確認並提交預約" });
  expect(await confirm.isDisabled()).toBe(true);
  await centre.getByRole("checkbox", { name: "我已閱讀並同意以上義工條款" }).check();
  await confirm.click();
  await centre.getByRole("heading", { name: activity.title, exact: true }).waitFor();
  await centre.getByRole("button", { name: "過往場次", exact: true }).click();
  await centre.getByRole("button", { name: "下一頁" }).click();
  await centre.getByRole("heading", { name: "過往場次 2" }).waitFor();
  expect(await centre.getByRole("button", { name: "取消預約" }).count()).toBe(0);
  await checkWidth(page);
  await centre.getByRole("button", { name: "服務紀錄" }).click();
  await centre.getByRole("heading", { name: "我的服務紀錄" }).waitFor();
  await centre.getByRole("button", { name: "預約場次", exact: true }).click();
  expect(await search.inputValue()).toBe("測試");
  await centre.getByRole("button", { name: /我的預約/ }).click();
  await centre.getByRole("button", { name: "取消預約", exact: true }).click();
  await centre.getByRole("button", { name: "保留預約" }).click();
  await centre.getByRole("button", { name: "取消預約", exact: true }).click();
  await centre.getByRole("button", { name: "確認取消", exact: true }).click();
  await centre.getByText("暫未有即將參與的預約").waitFor();
  expect(writes).toEqual(["claim", "book", "cancel"]);
  await centre.getByRole("button", { name: "登出", exact: true }).click();
  await centre.getByRole("button", { name: "取得登入電郵" }).waitFor();
  await checkWidth(page);
}
