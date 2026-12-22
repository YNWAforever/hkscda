import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { shortRecordReference } from "../../../src/lib/admin/recordReference";
import { ACCOUNTS, E2E_PASSWORD, startFakeSupabase, type FakeSupabase } from "./fakeSupabase";
import { checkSupporterJourney, checkVolunteerJourney } from "./memberJourneys";

/**
 * Admin panel browser flows against the production build, served by the real
 * preview server, with Supabase replaced by `fakeSupabase.ts`. Run it through
 * `bun run test:e2e` (tests/e2e/run.ts), which builds with the fake's URL baked in.
 * Calling this file directly needs E2E_SKIP_BUILD=1 and an existing matching build.
 */

export const E2E_SUPABASE_PORT = 54331;
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 4174);
const APP = `http://127.0.0.1:${APP_PORT}`;
const TEST_TIMEOUT = 60_000;

let fake: FakeSupabase;
let preview: ReturnType<typeof Bun.spawn>;
let browser: Browser;
let context: BrowserContext;
let page: Page;
let consoleErrors: string[] = [];

/** Errors a test provokes on purpose (a refused login, a forced 500) are not page faults. */
const EXPECTED_CONSOLE = [/Failed to load resource/];

// Binding catches stale listeners before a run and proves shutdown closed both ports.
async function requireFreePort(port: number) {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => {
      probe.close((error) => (error ? reject(error) : resolve()));
    });
  });
}

beforeAll(async () => {
  await requireFreePort(APP_PORT);
  await requireFreePort(APP_PORT + 1);
  fake = startFakeSupabase(E2E_SUPABASE_PORT);
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  // Own the actual preview process so SIGTERM reaches its server/child cleanup.
  // Killing a package-script wrapper can leave an old build listening for the next run.
  preview = Bun.spawn(["node", "scripts/nitro-preview-fast.mjs"], {
    cwd: root,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(APP_PORT),
      NITRO_HOST: "127.0.0.1",
      NITRO_PORT: String(APP_PORT),
      NITRO_PREVIEW_UPSTREAM_PORT: String(APP_PORT + 1),
      BUN_EXECUTABLE: process.execPath,
      SUPABASE_URL: fake.url,
      SUPABASE_SERVICE_ROLE_KEY: "e2e-service-role-key",
      VITE_SUPABASE_URL: fake.url,
      VITE_SUPABASE_ANON_KEY: "e2e-anon-key",
    },
    stdout: "ignore",
    stderr: "ignore",
  });
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt++) {
    if (preview.exitCode !== null)
      throw new Error(`Admin E2E preview exited before readiness (${preview.exitCode})`);
    ready = await fetch(`${APP}/admin/login`)
      .then((response) => response.status < 500)
      .catch(() => false);
    if (ready) break;
    await Bun.sleep(500);
  }
  if (!ready) throw new Error("Admin E2E preview did not become ready");
  // Same browser as the repo's other browser tests: installed Google Chrome, or an override.
  browser = await chromium.launch(
    process.env.E2E_CHROMIUM_PATH
      ? { executablePath: process.env.E2E_CHROMIUM_PATH }
      : { channel: "chrome" },
  );
}, 90_000);

afterAll(async () => {
  try {
    await browser?.close();
    if (preview?.exitCode === null) preview.kill();
    await preview?.exited;
    await requireFreePort(APP_PORT);
    await requireFreePort(APP_PORT + 1);
  } finally {
    fake?.stop();
  }
});

beforeEach(async () => {
  fake.reset();
  await context?.close();
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  page = await context.newPage();
  consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (EXPECTED_CONSOLE.some((pattern) => pattern.test(message.text()))) return;
    consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
});

async function signIn(email: string, password = E2E_PASSWORD) {
  await page.goto(`${APP}/admin/login`);
  await page.fill("#admin-login-email", email);
  await page.fill("#admin-login-password", password);
  await page.click("button[type=submit]");
}

/** Sign-in with no redirect lands on the task overview, first in the navigation. */
const SIGN_IN_LANDING = /\/admin\/tasks\/?(?:\?|$)/;

async function signInAsAdminAndOpenDashboard() {
  await signIn("admin@e2e.test");
  await page.waitForURL(SIGN_IN_LANDING);
  // The tests below start from the animal dashboard, one navigation away from the landing page.
  await page.goto(`${APP}/admin?section=cat`);
  await page.waitForURL(/\/admin\?section=/);
  await page.getByRole("heading", { level: 1 }).first().waitFor();
}

describe("member self-service", () => {
  for (const width of [390, 1280]) {
    test(
      `supporter recovers, retries, manages preferences and signs out at ${width}px`,
      async () => {
        await checkSupporterJourney(page, fake, APP, width);
        expect(consoleErrors).toEqual([]);
      },
      TEST_TIMEOUT,
    );
    test(
      `volunteer verifies, books, pages through history and cancels at ${width}px`,
      async () => {
        await checkVolunteerJourney(page, fake, APP, width);
        expect(consoleErrors).toEqual([]);
      },
      TEST_TIMEOUT,
    );
  }
});

describe("volunteer approval queue and day-of roster", () => {
  for (const role of ["admin", "staff"] as const) {
    test(
      `${role} can approve from a filtered queue and open today's roster`,
      async () => {
        const activityId = "a0000000-0000-4000-8000-000000000001";
        const registrationId = "b0000000-0000-4000-8000-000000000001";
        const attendeeId = "b0000000-0000-4000-8000-000000000002";
        const waitingId = "b0000000-0000-4000-8000-000000000003";
        const now = Date.now();
        const stamp = new Date(now - 1_000).toISOString();
        const upcoming = new Date(now + 3_600_000).toISOString();
        const activity = {
          id: activityId,
          type: "other",
          title: "Fixture shelter shift",
          description: "Fixture shift details",
          status: "published",
          starts_at: stamp,
          ends_at: upcoming,
          location: "Fixture shelter",
          capacity: 5,
          registration_modes: ["individual"],
          updated_at: stamp,
          policy_revision: 1,
          policy_version_id: null,
          approved: 2,
          shortages: [],
        };
        const registration = {
          id: registrationId,
          activity_id: activityId,
          contact_name: "Fixture applicant",
          contact_email: "fixture@example.invalid",
          contact_phone: "00000000",
          registration_type: "individual",
          participant_count: 1,
          status: "pending",
          attendance_status: "not_marked",
          declared_age: 25,
          created_at: stamp,
          updated_at: stamp,
        };
        const operationId = "c0000000-0000-4000-8000-000000000001";
        const attendanceWrites: string[] = [];
        fake.respond("/rest/v1/rpc/volunteer_roster_attendance_command", async (request) => {
          const { p_actor, p_command } = await request.json();
          expect(p_actor).toBe(ACCOUNTS[role]!.id);
          expect(p_command.action).toBe("attendance_preview");
          expect(
            p_command.entries.map((entry: { registration_id: string }) => entry.registration_id),
          ).toEqual([attendeeId]);
          return Response.json({
            kind: "ready",
            operation: {
              id: operationId,
              action: "roster_attendance",
              created_at: stamp,
              expires_at: upcoming,
              activity_id: activityId,
              activity_title: activity.title,
              scope: { kind: "page", page: 1, page_size: 25, selected_count: 1 },
              state: "previewed",
              rows: [
                {
                  registration_id: attendeeId,
                  contact_name: "Fixture attendee",
                  participant_count: 2,
                  before: {
                    registration_status: "approved",
                    attendance_status: "not_marked",
                    updated_at: stamp,
                  },
                  target: p_command.entries[0],
                  decision: "ready",
                  reason: null,
                },
              ],
              results: null,
              notifications: [],
            },
          });
        });
        let writes = 0;
        let schedulingWrites = 0;
        for (const rpc of ["volunteer_review_shift", "volunteer_policy_command"]) {
          fake.respond(`/rest/v1/rpc/${rpc}`, async (request) => {
            const { p_command } = await request.json();
            if (["generate", "publish"].includes(p_command.action)) schedulingWrites += 1;
            return Response.json({ kind: "invalid" });
          });
        }
        const counts = () => ({
          upcoming: writes ? 0 : 1,
          overdue: 0,
          total: writes ? 0 : 1,
          asOf: new Date().toISOString(),
        });
        fake.respond("/rest/v1/rpc/volunteer_task_command", () =>
          Response.json({ tasks: [], notifications: [] }),
        );
        fake.respond("/rest/v1/rpc/volunteer_pending_snapshot", () =>
          Response.json({ counts: counts(), registrations: [], page: 1, pageSize: 0 }),
        );
        fake.respond("/rest/v1/rpc/volunteer_pending_work_snapshot", async (request) => {
          const { p_scope, p_page, p_query } = await request.json();
          const pending =
            writes ||
            p_scope === "overdue" ||
            (p_query && !registration.contact_name.includes(p_query))
              ? []
              : [
                  {
                    id: registrationId,
                    activity_id: activityId,
                    contact_name: registration.contact_name,
                    profile_id: null,
                    participant_count: 1,
                    status: "pending",
                    title: activity.title,
                    starts_at: upcoming,
                    ends_at: null,
                    location: activity.location,
                    capacity: 5,
                    approved_participants: 2,
                    remaining_capacity: 3,
                  },
                ];
          return Response.json({
            counts: counts(),
            registrations: pending,
            page: p_page,
            pageSize: 25,
            filteredTotal: pending.length,
          });
        });
        fake.respond("/rest/v1/volunteer_activity", (request) =>
          request.method === "HEAD"
            ? new Response(null, { headers: { "content-range": "*/1" } })
            : Response.json([activity]),
        );
        fake.respond("/rest/v1/volunteer_registration", () =>
          Response.json([{ ...registration, status: writes ? "approved" : "pending" }]),
        );
        fake.respond("/rest/v1/rpc/volunteer_activity_counts", () =>
          Response.json([
            {
              activity_id: activityId,
              approved_participants: 2 + writes,
              pending_participants: 1 - writes,
              waitlisted_participants: 1,
            },
          ]),
        );
        fake.respond("/rest/v1/rpc/volunteer_policy_evaluate", () =>
          Response.json({
            allowed: true,
            reason: "available",
            capacity: 5,
            confirmed: 2,
            remaining: 3,
          }),
        );
        fake.respond(
          "/rest/v1/rpc/set_volunteer_registration_status_with_audit",
          async (request) => {
            const payload = await request.json();
            if (
              payload.p_status !== "approved" ||
              payload.p_actor_user_id !== ACCOUNTS[role]!.id ||
              payload.p_expected_updated_at !== stamp ||
              payload.p_registration_id !== registrationId
            )
              return Response.json({ kind: "conflict", reason: "fixture_invalid_approval" });
            writes += 1;
            return Response.json({
              kind: "updated",
              registration: { ...registration, status: "approved" },
            });
          },
        );
        fake.respond("/rest/v1/rpc/volunteer_bulk_command", async (request) => {
          const { p_command } = await request.json();
          if (p_command.action === "templates")
            return Response.json({ kind: "listed", templates: [] });
          if (p_command.action === "detail")
            return Response.json({
              kind: "detail",
              attendance_contract: 1,
              asOf: new Date().toISOString(),
              activity,
              total: 3,
              history_total: 0,
              history: [],
              registrations: [
                {
                  ...registration,
                  id: waitingId,
                  contact_name: "Fixture waitlisted",
                  status: "waitlisted",
                },
                {
                  ...registration,
                  id: attendeeId,
                  contact_name: "Fixture attendee",
                  status: "approved",
                  participant_count: 2,
                },
                {
                  ...registration,
                  status: writes ? "approved" : "pending",
                  attendance_status: writes ? "attended" : "not_marked",
                },
              ],
            });
          return Response.json({ kind: "listed", activities: [activity], total: 1, page_size: 25 });
        });

        const english = role === "staff";
        await page.setViewportSize({ width: english ? 390 : 1280, height: 850 });
        await page.addInitScript(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          english ? "en" : "zh",
        );
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin/volunteers`);
        await page.locator('a[href*="/admin/volunteers/tasks?pending_scope=all"]').first().click();
        const scope = page.getByRole("button", {
          name: english ? "Upcoming" : "即將開始",
          exact: true,
        });
        await scope.click();
        const search = page.getByRole("searchbox");
        await search.fill("Fixture applicant");
        await search.press("Enter");
        const applicant = page.locator(`#pending-${registrationId}`);
        await applicant
          .getByRole("link", { name: english ? "View / process application" : "查看／處理申請" })
          .click();
        await page
          .getByRole("button", { name: english ? "Approve" : "已批准", exact: true })
          .click();
        await page
          .getByText(english ? "Review result saved." : "審核結果已儲存。", { exact: true })
          .waitFor();
        expect(writes).toBe(1);
        await page
          .getByRole("link", {
            name: english ? "Back to pending applications" : "返回待審清單",
            exact: true,
          })
          .click();
        await page.waitForURL(
          (url) =>
            url.pathname.endsWith("/volunteers/tasks") &&
            url.searchParams.get("pending_scope") === "upcoming",
        );
        await page
          .getByText(english ? "No registrations are awaiting approval." : "目前沒有待審批報名。", {
            exact: true,
          })
          .waitFor();
        expect(await search.inputValue()).toBe("Fixture applicant");
        expect(new URL(page.url()).searchParams.has("q")).toBe(false);

        await page.goto(`${APP}/admin/volunteers`);
        await page
          .getByRole("link", {
            name: english ? "Open attendance roster" : "開啟出席名單",
            exact: true,
          })
          .click();
        const roster = page.getByRole("dialog");
        await roster
          .getByText(
            english
              ? "Approved 3 / 5 people · 2 places remaining"
              : "已批准 3 / 5 人 · 尚餘 2 個名額",
            { exact: true },
          )
          .waitFor();
        await roster
          .getByRole("button", {
            name: english ? "Select eligible on this page (1)" : "選取本頁可點名報名（1 筆）",
            exact: true,
          })
          .click();
        expect(
          await roster
            .locator(`#registration-${attendeeId} input[type=checkbox]`)
            .first()
            .isChecked(),
        ).toBe(true);
        expect(
          await roster
            .locator(`#registration-${waitingId} input[type=checkbox]`)
            .first()
            .isChecked(),
        ).toBe(false);
        expect(
          await roster
            .locator(`#registration-${waitingId} input[type=checkbox]`)
            .first()
            .isDisabled(),
        ).toBe(true);
        expect(await roster.locator("select").count()).toBe(1);
        page.on("request", (request) => {
          if (!request.url().endsWith("/api/admin/volunteers/bulk")) return;
          const command = request.postDataJSON() as { action?: string } | null;
          if (command?.action === "attendance_apply") attendanceWrites.push(command.action);
        });
        await roster
          .getByRole("button", {
            name: english ? "Preview selected attendance" : "預覽所選點名",
            exact: true,
          })
          .click();
        await roster
          .getByRole("heading", {
            name: english ? "Per-person change preview" : "逐人變更預覽",
            exact: true,
          })
          .waitFor();
        expect(attendanceWrites).toEqual([]);
        expect(schedulingWrites).toBe(0);
      },
      TEST_TIMEOUT,
    );
  }
});

function animalRow(overrides: Record<string, unknown>) {
  return {
    id: crypto.randomUUID(),
    type: "cat",
    name: "豆豆",
    name_en: "Dou Dou",
    gender: "female",
    age: "約 2 歲",
    age_en: "About 2",
    status: "available",
    adoption_eligible: true,
    sponsorship_eligible: false,
    retired_at: null,
    publication_state: "published",
    image_url: null,
    created_at: "2026-10-01T03:00:00+08:00",
    updated_at: "2026-10-01T03:00:00+08:00",
    code: "C-001",
    ...overrides,
  };
}

describe("adoption figures CSV import", () => {
  test(
    "previews identical historical rows, rejects a bad total, and fences a replacement",
    async () => {
      const figures = Array.from({ length: 20 }, (_, index) => ({
        month: `202${4 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`,
        cat_count: 6,
        dog_count: 13,
        count: 19,
        version: 1,
        updated_at: "2026-12-16T00:00:00Z",
      }));
      const csv = [
        "month,cat_count,dog_count,total",
        ...figures.map(({ month }) => `${month.slice(0, 7)},6,13,19`),
      ].join("\n");
      fake.respond("/rest/v1/adoption_impact_months", (request) => {
        const filter = new URL(request.url).searchParams.get("month");
        return Response.json(
          filter?.startsWith("in.")
            ? figures.filter(({ month }) => filter.includes(month))
            : figures,
        );
      });
      const rpc = "/rest/v1/rpc/import_adoption_impact_with_audit";
      let writes = 0;
      fake.respond(rpc, async (request) => {
        const payload = await request.json();
        expect(payload.p_rows[0].expected_version).toBe(writes + 1);
        writes += 1;
        if (writes === 1) {
          figures[0]!.version = 2;
          return Response.json(
            { code: "40001", message: "Stale adoption figure version" },
            { status: 409 },
          );
        }
        figures[0] = { ...figures[0]!, cat_count: 7, count: 20, version: 3 };
        return Response.json({ changed: 1, unchanged: 0 });
      });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content/adoption-impact`);

      const upload = (text: string) =>
        page.locator('input[type="file"]').setInputFiles({
          name: "adoption.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(text),
        });
      await upload(csv);
      const preview = page.getByRole("table", { name: "匯入預覽" });
      await preview.waitFor();
      expect(await preview.getByText("相同", { exact: true }).count()).toBe(20);
      expect(await page.getByRole("button", { name: "確認匯入 0 個月份" }).isDisabled()).toBe(true);
      expect(writes).toBe(0);

      await upload("month,cat_count,dog_count,total\n2024-01,7,13,19");
      await page.getByText(/未能預覽/).waitFor();
      expect(writes).toBe(0);

      const replacement = "month,cat_count,dog_count,total\n2024-01,7,13,20";
      await upload(replacement);
      const confirm = page.getByRole("button", { name: "確認匯入 1 個月份" });
      await confirm.click();
      await page.getByText(/部分月份的數字已有更新/).waitFor();
      await upload(replacement);
      await confirm.click();
      await page.getByText(/已匯入 1 個月份/).waitFor();
      expect(writes).toBe(2);

      await page.getByText("查看較早月份的數字").click();
      const archived = page.getByRole("row", { name: "2024-01 7 13 20" });
      await archived.waitFor();
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("sprint 14 team coverage and guided handoff", () => {
  const ADMIN_ID = ACCOUNTS.admin!.id;
  const STAFF_ID = ACCOUNTS.staff!.id;
  const DISABLED_OWNER = "00000000-0000-4000-8000-0000000000d1";
  const OTHER_OWNER = "00000000-0000-4000-8000-0000000000d2";
  const STAGE_ID = "00000000-0000-4000-8000-0000000000c1";
  const CASE_ONE = "00000000-0000-4000-8000-0000000000e1";
  const CASE_TWO = "00000000-0000-4000-8000-0000000000e2";
  const SUP_ONE = "00000000-0000-4000-8000-0000000000b1";
  const PLEDGE_ONE = "00000000-0000-4000-8000-0000000000f1";
  const PLEDGE_TWO = "00000000-0000-4000-8000-0000000000f2";
  const OPERATION_ID = "00000000-0000-4000-8000-0000000000aa";

  const stage = {
    id: STAGE_ID,
    category: "adoption_case",
    key: "new",
    labelZh: "新個案",
    labelEn: "New case",
    sortOrder: 1,
    color: "blue",
    isActive: true,
    isSystem: true,
    isClosing: false,
    isFinal: false,
  };

  const ownerRow = (overrides: Record<string, unknown> = {}) => ({
    ownerId: DISABLED_OWNER,
    email: "former.staff@example.test",
    role: "staff",
    accountState: "disabled",
    count: 1,
    overdueCount: 0,
    oldestAt: "2026-12-03T00:00:00.000Z",
    ...overrides,
  });

  const adoptionDomain = (overrides: Record<string, unknown> = {}) => ({
    domain: "adoption",
    handoffAllowed: true,
    totalOpenCount: 2,
    unassignedCount: 1,
    overdueCount: 0,
    inactiveAssignedCount: 1,
    oldestOpenAt: "2026-12-01T00:00:00.000Z",
    oldestUnassignedAt: "2026-12-02T00:00:00.000Z",
    oldestOverdueDueAt: null,
    oldestInactiveAt: "2026-12-03T00:00:00.000Z",
    owners: [ownerRow()],
    ...overrides,
  });

  const supporterDomain = (overrides: Record<string, unknown> = {}) => ({
    domain: "supporter",
    handoffAllowed: true,
    totalCount: 4,
    unassignedCount: 1,
    inactiveAssignedCount: 0,
    oldestUnassignedAt: "2026-12-02T00:00:00.000Z",
    oldestInactiveAt: null,
    owners: [
      ownerRow({
        ownerId: OTHER_OWNER,
        email: "finance@example.test",
        role: "treasurer",
        accountState: "active",
        count: 2,
        overdueCount: null,
      }),
    ],
    ...overrides,
  });

  const sponsorshipDomain = (overrides: Record<string, unknown> = {}) => ({
    domain: "sponsorship",
    handoffAllowed: true,
    totalOpenCount: 1,
    unassignedCount: 0,
    inactiveAssignedCount: 0,
    oldestOpenAt: "2026-12-05T00:00:00.000Z",
    oldestUnassignedAt: null,
    oldestInactiveAt: null,
    owners: [],
    ...overrides,
  });

  const coveragePayload = (domains: unknown[]) => ({
    coverage: { generatedAt: "2026-12-21T02:00:00.000Z", domains },
  });

  const personalFor = (role: "admin" | "staff" | "treasurer") => ({
    role,
    myCases: {
      state: "ready",
      count: 1,
      items: [
        {
          id: CASE_ONE,
          applicantName: "Fixture personal case",
          animalType: "cat",
          createdAt: "2026-12-18T02:00:00.000Z",
          href: `/admin/applications/${CASE_ONE}`,
        },
      ],
    },
    myFollowups: { state: "ready", count: 0, items: [] },
    urgentFollowups: { state: "ready", count: 0, items: [] },
    waitingOnMe: { state: "ready", count: 0, items: [] },
    activityTrail: { state: "ready", count: 0, items: [] },
    completedToday: { state: "ready", total: 0, categories: [] },
  });

  async function mockDashboardChrome(role: "admin" | "staff" | "treasurer") {
    await page.route(
      (url) => url.pathname === "/api/admin/onboarding",
      (route) =>
        route.fulfill({
          json: {
            role,
            isNewAccount: false,
            started: false,
            completedStepIds: [],
            dismissed: false,
            allCompleted: false,
          },
        }),
    );
    await page.route(
      (url) => url.pathname === "/api/admin/catch-up",
      (route) =>
        route.fulfill({
          json: {
            role,
            status: "ready",
            lastCaughtUpAt: "2026-12-20T10:00:00.000Z",
            checkedAt: "2026-12-21T02:00:00.000Z",
            complete: true,
            groups: [],
          },
        }),
    );
    await page.route(
      (url) => url.pathname === "/api/admin/task-overview",
      (route) => route.fulfill({ json: { cards: [], personal: personalFor(role) } }),
    );
  }

  test(
    "admin coverage is counts-only, retryable and keyboard accessible",
    async () => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await mockDashboardChrome("admin");
      await page.route(
        (url) => url.pathname === "/api/admin/access/users",
        (route) =>
          route.fulfill({
            json: {
              users: [
                { authUserId: STAFF_ID, email: "staff@e2e.test", role: "staff", status: "active" },
              ],
            },
          }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/adoptions/statuses",
        (route) => route.fulfill({ json: { statuses: [stage] } }),
      );
      let coverageCalls = 0;
      await page.route(
        (url) => url.pathname === "/api/admin/team-coverage",
        (route) => {
          coverageCalls++;
          if (coverageCalls === 1) {
            return route.fulfill({ status: 503, json: { error: "Temporarily unavailable" } });
          }
          return route.fulfill({
            json: coveragePayload([adoptionDomain(), supporterDomain(), sponsorshipDomain()]),
          });
        },
      );

      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "團隊覆蓋", exact: true }).waitFor();
      await page
        .getByText("未能讀取團隊覆蓋；你的個人工作不受影響。", {
          exact: true,
        })
        .waitFor();
      await page.getByText("Fixture personal case", { exact: true }).waitFor();
      const retry = page.getByRole("button", { name: "重新載入", exact: true });
      await retry.waitFor();
      await retry.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "領養個案", exact: true }).waitFor();
      await page.getByText("需要重新分派", { exact: true }).first().waitFor();
      expect(await page.locator('a[href="/admin/applications?owner=unassigned"]').count()).toBe(1);
      expect(await page.locator('a[href="/admin/applications?overdue=true"]').count()).toBe(1);
      expect(
        await page
          .locator(`a[href="/admin/applications?owner=user&ownerUser=${DISABLED_OWNER}"]`)
          .count(),
      ).toBe(1);
      const adoption = page.locator('article[aria-labelledby="team-coverage-adoption"]');
      const trigger = adoption.getByRole("button", {
        name: "移交 former.staff@example.test",
        exact: true,
      });
      await trigger.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      expect(await dialog.getByLabel("新負責人", { exact: true }).count()).toBe(1);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") === "移交 former.staff@example.test",
      );
      for (const variant of [
        { language: "zh", label: "團隊覆蓋", domain: "領養個案", width: 390 },
        { language: "en", label: "Team coverage", domain: "Adoption cases", width: 1280 },
        { language: "en", label: "Team coverage", domain: "Adoption cases", width: 390 },
      ] as const) {
        await page.setViewportSize({ width: variant.width, height: 900 });
        await page.evaluate(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          variant.language,
        );
        await page.reload();
        await page.getByRole("heading", { name: variant.label, exact: true }).waitFor();
        await page.getByRole("heading", { name: variant.domain, exact: true }).waitFor();
        const widths = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
      }
      expect(consoleErrors.filter((text) => !text.includes("Failed to load resource"))).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "admin cancels, previews and completes a guided adoption handoff with next gap",
    async () => {
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.setViewportSize({ width: 1280, height: 900 });
      await mockDashboardChrome("admin");
      let applied = false;
      let previewCalls = 0;
      let applyCalls = 0;
      const previewBodies: Array<Record<string, unknown>> = [];
      const mutations: string[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (
          url.pathname.startsWith("/api/admin/") &&
          !url.pathname.startsWith("/api/admin/session/") &&
          !["GET", "HEAD", "OPTIONS"].includes(request.method())
        ) {
          mutations.push(`${request.method()} ${url.pathname}`);
        }
      });
      await page.route(
        (url) => url.pathname === "/api/admin/adoptions/statuses",
        (route) => route.fulfill({ json: { statuses: [stage] } }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/access/users",
        (route) =>
          route.fulfill({
            json: {
              users: [
                { authUserId: STAFF_ID, email: "staff@e2e.test", role: "staff", status: "active" },
                { authUserId: ADMIN_ID, email: "admin@e2e.test", role: "admin", status: "active" },
              ],
            },
          }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/team-coverage",
        (route) =>
          route.fulfill({
            json: coveragePayload([
              adoptionDomain({
                unassignedCount: applied ? 0 : 1,
                totalOpenCount: applied ? 1 : 2,
                owners: [ownerRow({ count: 1, overdueCount: 0 })],
              }),
              supporterDomain({
                unassignedCount: 1,
                inactiveAssignedCount: 0,
                owners: [],
              }),
            ]),
          }),
      );
      const pendingOperation = {
        operationId: OPERATION_ID,
        assigneeUserId: STAFF_ID,
        statusId: STAGE_ID,
        minAgeDays: 0,
        filterHash: "a".repeat(64),
        createdAt: "2026-12-21T02:00:00.000Z",
        expiresAt: "2099-12-21T02:00:00.000Z",
        state: "queued",
        items: [
          {
            entityId: CASE_ONE,
            status: "pending",
            reasonCode: null,
            beforeAssignee: null,
            afterAssignee: STAFF_ID,
            expectedUpdatedAt: null,
            expectedRowVersion: 1,
          },
          {
            entityId: CASE_TWO,
            status: "skipped",
            reasonCode: "too_recent",
            beforeAssignee: null,
            afterAssignee: null,
            expectedUpdatedAt: null,
            expectedRowVersion: 1,
          },
        ],
      };
      const doneOperation = {
        ...pendingOperation,
        state: "done",
        items: [{ ...pendingOperation.items[0], status: "succeeded" }, pendingOperation.items[1]],
      };
      let currentOperation: unknown = pendingOperation;
      await page.route(
        (url) => url.pathname === "/api/admin/adoptions/assignment-bulk",
        (route) => {
          if (route.request().method() === "GET") return route.fulfill({ json: currentOperation });
          const body = route.request().postDataJSON() as Record<string, unknown>;
          if (body.action === "handoff_preview") {
            previewCalls++;
            previewBodies.push(body);
            currentOperation = pendingOperation;
            return route.fulfill({ json: pendingOperation });
          }
          if (body.action === "apply") {
            applyCalls++;
            applied = true;
            currentOperation = doneOperation;
            return route.fulfill({ json: doneOperation });
          }
          return route.fulfill({ status: 400, json: { error: "unexpected" } });
        },
      );

      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "Adoption cases", exact: true }).waitFor();
      const open = page.getByRole("button", { name: "Assign unassigned cases", exact: true });
      await open.click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      expect(previewCalls).toBe(0);
      expect(applyCalls).toBe(0);

      await open.click();
      await dialog.waitFor();
      await dialog.getByLabel("New owner", { exact: true }).selectOption(STAFF_ID);
      await dialog.getByLabel("Case stage", { exact: true }).selectOption(STAGE_ID);
      await dialog.getByRole("button", { name: "Preview handoff", exact: true }).click();
      await dialog.getByText(CASE_ONE, { exact: true }).waitFor();
      await dialog.getByText("too_recent", { exact: false }).waitFor();
      expect(previewBodies).toHaveLength(1);
      const previewBody = previewBodies[0]!;
      expect(previewBody.action).toBe("handoff_preview");
      expect(previewBody.assigneeUserId).toBe(STAFF_ID);
      expect(previewBody.statusId).toBe(STAGE_ID);
      expect(previewBody.minAgeDays).toBe(0);
      expect(previewBody.source).toEqual({ owners: [], includeUnassigned: true });

      const applyButton = dialog.getByRole("button", {
        name: "Apply pending items",
        exact: true,
      });
      expect(await applyButton.isDisabled()).toBe(true);
      await dialog.getByRole("checkbox").check();
      await applyButton.click();
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await completion.getByText("1 moved · 1 skipped", { exact: true }).waitFor();
      const targetLink = completion.getByRole("link", {
        name: "Open staff@e2e.test's queue",
        exact: true,
      });
      await targetLink.waitFor();
      expect(await targetLink.getAttribute("href")).toBe(
        `/admin/applications?owner=user&ownerUser=${STAFF_ID}`,
      );
      await dialog
        .getByRole("button", { name: "Next coverage gap: former.staff@example.test", exact: true })
        .waitFor();
      expect(
        await completion.evaluate(
          (element) =>
            element === document.activeElement || element.contains(document.activeElement),
        ),
      ).toBe(true);
      expect(applyCalls).toBe(1);
      expect(mutations).toEqual([
        "POST /api/admin/adoptions/assignment-bulk",
        "POST /api/admin/adoptions/assignment-bulk",
      ]);
      await completion.getByRole("button", { name: "Back to team coverage", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await page.getByRole("heading", { name: "Team coverage", exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer completes unassigned supporter handoff on mobile and cannot hand off sponsorships",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await mockDashboardChrome("treasurer");
      let applied = false;
      let applyCalls = 0;
      const previewBodies: Array<Record<string, unknown>> = [];
      await page.route(
        (url) => url.pathname === "/api/admin/supporters/assignment-assignees",
        (route) =>
          route.fulfill({
            json: { assignees: [{ authUserId: ADMIN_ID, email: "admin@e2e.test", role: "admin" }] },
          }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/team-coverage",
        (route) =>
          route.fulfill({
            json: coveragePayload([
              supporterDomain({
                unassignedCount: applied ? 0 : 1,
                inactiveAssignedCount: 0,
                owners: [],
              }),
              sponsorshipDomain({
                handoffAllowed: false,
                totalOpenCount: 2,
                unassignedCount: 1,
                owners: [
                  ownerRow({
                    ownerId: OTHER_OWNER,
                    email: "coordinator@example.test",
                    role: "staff",
                    accountState: "active",
                    overdueCount: null,
                    count: 2,
                  }),
                ],
              }),
            ]),
          }),
      );
      const pendingOperation = {
        operationId: OPERATION_ID,
        assigneeUserId: ADMIN_ID,
        filterHash: "b".repeat(64),
        createdAt: "2026-12-21T02:00:00.000Z",
        expiresAt: "2099-12-21T02:00:00.000Z",
        state: "queued",
        items: [
          {
            entityId: SUP_ONE,
            status: "pending",
            reasonCode: null,
            expectedVersion: 1,
            beforeAssignee: null,
            afterAssignee: ADMIN_ID,
          },
        ],
      };
      const doneOperation = {
        ...pendingOperation,
        state: "done",
        items: [{ ...pendingOperation.items[0], status: "succeeded" }],
      };
      await page.route(
        (url) => url.pathname === "/api/admin/supporters/assignment-bulk",
        (route) => {
          const body = route.request().postDataJSON() as Record<string, unknown>;
          if (body.action === "handoff_preview") {
            previewBodies.push(body);
            return route.fulfill({ json: pendingOperation });
          }
          if (body.action === "apply") {
            applyCalls++;
            applied = true;
            return route.fulfill({ json: doneOperation });
          }
          return route.fulfill({ status: 400, json: { error: "unexpected" } });
        },
      );

      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "團隊覆蓋", exact: true }).waitFor();
      expect(await page.getByRole("heading", { name: "領養個案", exact: true }).count()).toBe(0);
      const sponsorship = page.locator('article[aria-labelledby="team-coverage-sponsorship"]');
      await sponsorship
        .getByText("你的角色可查看跟進覆蓋範圍；跟進負責人由職員或管理員移交。", { exact: true })
        .waitFor();
      expect(await sponsorship.getByRole("button").count()).toBe(0);
      await page.getByRole("button", { name: "指派未指派支持者", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await dialog.getByLabel("新負責人", { exact: true }).selectOption(ADMIN_ID);
      await dialog.getByRole("button", { name: "建立移交預覽", exact: true }).click();
      await dialog.getByText(SUP_ONE, { exact: true }).waitFor();
      expect(previewBodies).toHaveLength(1);
      expect(previewBodies[0]!.source).toEqual({ owners: [], includeUnassigned: true });
      await dialog.getByLabel("確認已核對所選範圍及套用前後差異", { exact: true }).check();
      await dialog.getByRole("button", { name: "套用待處理項目", exact: true }).click();
      const completion = page.getByRole("region", { name: "完成結果" });
      await completion.waitFor();
      await completion.getByText("已移交 1 筆", { exact: true }).waitFor();
      const targetLink = completion.getByRole("link", {
        name: "開啟 admin@e2e.test 的隊列",
        exact: true,
      });
      expect(await targetLink.getAttribute("href")).toBe(
        `/admin/supporters?owner=user&ownerUser=${ADMIN_ID}`,
      );
      expect(await dialog.getByRole("button", { name: /下一項需要覆蓋/ }).count()).toBe(0);
      expect(applyCalls).toBe(1);
      await completion.getByRole("button", { name: "返回團隊覆蓋", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      for (const variant of [
        { language: "zh", label: "團隊覆蓋", domain: "支持者", width: 1280 },
        { language: "en", label: "Team coverage", domain: "Supporters", width: 1280 },
        { language: "en", label: "Team coverage", domain: "Supporters", width: 390 },
      ] as const) {
        await page.setViewportSize({ width: variant.width, height: 900 });
        await page.evaluate(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          variant.language,
        );
        await page.reload();
        await page.getByRole("heading", { name: variant.label, exact: true }).waitFor();
        await page.getByRole("heading", { name: variant.domain, exact: true }).waitFor();
        expect(
          await page.getByRole("heading", { name: "Adoption cases", exact: true }).count(),
        ).toBe(0);
        expect(await page.getByRole("heading", { name: "領養個案", exact: true }).count()).toBe(0);
        const widths = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
      }
    },
    TEST_TIMEOUT,
  );

  test(
    "staff sees source errors, hands over sponsorship follow-ups and keeps adoption read-only",
    async () => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await mockDashboardChrome("staff");
      let applied = false;
      let previewCalls = 0;
      let applyCalls = 0;
      await page.route(
        (url) => url.pathname === "/api/admin/sponsorships/followup-assignees",
        (route) =>
          route.fulfill({
            json: { assignees: [{ authUserId: ADMIN_ID, email: "admin@e2e.test", role: "admin" }] },
          }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/team-coverage",
        (route) =>
          route.fulfill({
            json: coveragePayload([
              adoptionDomain({
                handoffAllowed: false,
                unassignedCount: 2,
                inactiveAssignedCount: 0,
                owners: [
                  ownerRow({
                    ownerId: OTHER_OWNER,
                    email: "coordinator@example.test",
                    role: "staff",
                    accountState: "active",
                    count: 2,
                    overdueCount: 0,
                  }),
                ],
              }),
              sponsorshipDomain({
                unassignedCount: 0,
                inactiveAssignedCount: applied ? 0 : 1,
                owners: applied
                  ? []
                  : [
                      ownerRow({
                        email: "former.followup@example.test",
                        overdueCount: null,
                      }),
                    ],
              }),
            ]),
          }),
      );
      const pendingOperation = {
        operationId: OPERATION_ID,
        assigneeUserId: ADMIN_ID,
        filterHash: "c".repeat(64),
        createdAt: "2026-12-21T02:00:00.000Z",
        expiresAt: "2099-12-21T02:00:00.000Z",
        state: "queued",
        items: [
          {
            entityId: PLEDGE_ONE,
            status: "pending",
            reasonCode: null,
            expectedVersion: 1,
            beforeAssignee: DISABLED_OWNER,
            afterAssignee: ADMIN_ID,
          },
          {
            entityId: PLEDGE_TWO,
            status: "skipped",
            reasonCode: "status_changed",
            expectedVersion: 1,
            beforeAssignee: DISABLED_OWNER,
            afterAssignee: DISABLED_OWNER,
          },
        ],
      };
      const doneOperation = {
        ...pendingOperation,
        state: "done",
        items: [{ ...pendingOperation.items[0], status: "succeeded" }, pendingOperation.items[1]],
      };
      await page.route(
        (url) => url.pathname === "/api/admin/sponsorships/followup-bulk",
        (route) => {
          const body = route.request().postDataJSON() as Record<string, unknown>;
          if (body.action === "handoff_preview") {
            previewCalls++;
            if (previewCalls === 1) {
              return route.fulfill({
                status: 409,
                json: { error: "No records match this handoff source" },
              });
            }
            return route.fulfill({ json: pendingOperation });
          }
          if (body.action === "apply") {
            applyCalls++;
            applied = true;
            return route.fulfill({ json: doneOperation });
          }
          return route.fulfill({ status: 400, json: { error: "unexpected" } });
        },
      );

      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.evaluate(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.reload();
      await page.getByRole("heading", { name: "Team coverage", exact: true }).waitFor();
      const adoption = page.locator('article[aria-labelledby="team-coverage-adoption"]');
      await adoption
        .getByText(
          "Your role can view coverage; an administrator handles case assignment and handoff.",
          {
            exact: true,
          },
        )
        .waitFor();
      expect(await adoption.getByRole("button").count()).toBe(0);
      await page
        .getByRole("button", { name: "Reassign 1 follow-up from disabled accounts", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await dialog.getByLabel("New owner", { exact: true }).selectOption(ADMIN_ID);
      await dialog.getByRole("button", { name: "Preview handoff", exact: true }).click();
      await dialog
        .getByText("This source has no eligible records in the current scope.", { exact: true })
        .waitFor();
      await dialog.getByRole("button", { name: "Preview handoff", exact: true }).click();
      await dialog.getByText(PLEDGE_ONE, { exact: true }).waitFor();
      await dialog.getByText("status_changed", { exact: false }).waitFor();
      expect(previewCalls).toBe(2);
      await dialog
        .getByLabel("I have checked the selected items and the changes before and after")
        .check();
      await dialog.getByRole("button", { name: "Apply pending items", exact: true }).click();
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await completion.getByText("1 moved · 1 skipped", { exact: true }).waitFor();
      const targetLink = completion.getByRole("link", {
        name: "Open admin@e2e.test's queue",
        exact: true,
      });
      expect(await targetLink.getAttribute("href")).toBe(
        `/admin/sponsorships?status=needs_followup&owner=user&ownerUser=${ADMIN_ID}`,
      );
      expect(
        await completion.getByRole("link", { name: "View remaining source items" }).count(),
      ).toBe(0);
      expect(await dialog.getByRole("button", { name: /Next coverage gap/ }).count()).toBe(0);
      expect(applyCalls).toBe(1);
      await completion.getByRole("button", { name: "Back to team coverage", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      for (const variant of [
        { language: "en", label: "Team coverage", domain: "Adoption cases", width: 390 },
        { language: "zh", label: "團隊覆蓋", domain: "領養個案", width: 1280 },
        { language: "zh", label: "團隊覆蓋", domain: "領養個案", width: 390 },
      ] as const) {
        await page.setViewportSize({ width: variant.width, height: 900 });
        await page.evaluate(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          variant.language,
        );
        await page.reload();
        await page.getByRole("heading", { name: variant.label, exact: true }).waitFor();
        await page.getByRole("heading", { name: variant.domain, exact: true }).waitFor();
        const adoptionCard = page.locator('article[aria-labelledby="team-coverage-adoption"]');
        expect(await adoptionCard.getByRole("button").count()).toBe(0);
        const widths = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
      }
    },
    TEST_TIMEOUT,
  );

  test(
    "coverage owner links open exact filtered lists and saved views keep the owner filter",
    async () => {
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.setViewportSize({ width: 1280, height: 900 });
      await mockDashboardChrome("admin");
      await page.route(
        (url) => url.pathname === "/api/admin/team-coverage",
        (route) =>
          route.fulfill({
            json: coveragePayload([
              adoptionDomain(),
              supporterDomain(),
              sponsorshipDomain({
                owners: [
                  ownerRow({
                    email: "former.followup@example.test",
                    overdueCount: null,
                  }),
                ],
                inactiveAssignedCount: 1,
              }),
            ]),
          }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/adoptions/statuses",
        (route) => route.fulfill({ json: { statuses: [stage] } }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/adoptions/cases",
        (route) => route.fulfill({ json: { cases: [], total: 0 } }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/supporters",
        (route) => route.fulfill({ json: { supporters: [], total: 0 } }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/supporters/assignment-assignees",
        (route) => route.fulfill({ json: { assignees: [] } }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/sponsorships/pledges",
        (route) => route.fulfill({ json: { pledges: [], total: 0 } }),
      );
      await page.route(
        (url) => url.pathname === "/api/admin/sponsorships/followup-assignees",
        (route) => route.fulfill({ json: { assignees: [] } }),
      );

      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      const casesResponse = page.waitForResponse(
        (response) =>
          response.url().includes("/api/admin/adoptions/cases?") &&
          response.url().includes("ownerUser="),
      );
      await page.goto(`${APP}/admin/applications?owner=user&ownerUser=${DISABLED_OWNER}`);
      const casesUrl = new URL((await casesResponse).url());
      expect(casesUrl.searchParams.get("owner")).toBe("user");
      expect(casesUrl.searchParams.get("ownerUser")).toBe(DISABLED_OWNER);
      expect(new URL(page.url()).searchParams.get("ownerUser")).toBe(DISABLED_OWNER);
      await page.getByRole("combobox", { name: "Owner filter", exact: true }).waitFor();
      await page.getByRole("button", { name: "Pin this view", exact: true }).click();
      const pinned = await page.evaluate(() => {
        const key = Object.keys(localStorage).find((entry) =>
          entry.startsWith("hkscda.admin.pinned-views."),
        );
        return key ? localStorage.getItem(key) : null;
      });
      expect(pinned).not.toBe(null);
      expect(pinned!).toContain("owner=user");
      expect(pinned!).toContain(`ownerUser=${DISABLED_OWNER}`);

      const supportersResponse = page.waitForResponse(
        (response) =>
          response.url().includes("/api/admin/supporters?") &&
          response.url().includes("owner=unassigned"),
      );
      await page.goto(`${APP}/admin/supporters?owner=unassigned`);
      const supportersUrl = new URL((await supportersResponse).url());
      expect(supportersUrl.searchParams.get("owner")).toBe("unassigned");
      expect(supportersUrl.searchParams.get("ownerUser")).toBe(null);
      await page.getByRole("combobox", { name: "Owner filter", exact: true }).waitFor();

      const pledgesResponse = page.waitForResponse(
        (response) =>
          response.url().includes("/api/admin/sponsorships/pledges?") &&
          response.url().includes("ownerUser="),
      );
      await page.goto(
        `${APP}/admin/sponsorships?status=needs_followup&owner=user&ownerUser=${DISABLED_OWNER}`,
      );
      const pledgesUrl = new URL((await pledgesResponse).url());
      expect(pledgesUrl.searchParams.get("status")).toBe("needs_followup");
      expect(pledgesUrl.searchParams.get("owner")).toBe("user");
      expect(pledgesUrl.searchParams.get("ownerUser")).toBe(DISABLED_OWNER);
      expect(await page.getByRole("combobox", { name: "Owner filter", exact: true }).count()).toBe(
        1,
      );
    },
    TEST_TIMEOUT,
  );
});

describe("sprint 13 guided setup and record return", () => {
  const setupChecksForRole = (role: "admin" | "staff" | "treasurer") => {
    if (role === "admin") {
      return [
        {
          id: "adoption_unassigned",
          section: "adoptions",
          state: "attention",
          href: "/admin/applications?owner=unassigned&backlog=case",
          value: 2,
        },
        {
          id: "payment_methods",
          section: "payments",
          state: "attention",
          href: "/admin/payment-methods",
        },
        {
          id: "volunteer_policy",
          section: "volunteers",
          state: "attention",
          href: "/admin/volunteers/settings",
        },
        {
          id: "volunteer_job",
          section: "volunteers",
          state: "attention",
          href: "/admin/volunteers",
        },
        {
          id: "volunteer_generation",
          section: "volunteers",
          state: "info",
          href: "/admin/volunteers/settings",
          value: 0,
        },
      ];
    }
    if (role === "staff") {
      return [
        {
          id: "adoption_unassigned",
          section: "adoptions",
          state: "attention",
          href: "/admin/applications?owner=unassigned&backlog=case",
          value: 2,
        },
        {
          id: "payment_methods",
          section: "payments",
          state: "attention",
          href: "/admin/payment-methods",
        },
        {
          id: "volunteer_job",
          section: "volunteers",
          state: "attention",
          href: "/admin/volunteers",
        },
      ];
    }
    return [
      {
        id: "sponsorship_proof_pending",
        section: "payments",
        state: "attention",
        href: "/admin/sponsorships?proof=pending",
        value: 1,
      },
      {
        id: "sponsorship_followup",
        section: "payments",
        state: "attention",
        href: "/admin/sponsorships?status=needs_followup",
        value: 1,
      },
      {
        id: "payment_methods",
        section: "payments",
        state: "attention",
        href: "/admin/payment-methods",
      },
    ];
  };

  const guideExpectations = {
    admin: {
      zhCheckId: "adoption_unassigned",
      zhGuide: "在最新個案上使用分派個案",
      enCheckId: "adoption_unassigned",
      enGuide: "Use Assign case on the latest case",
      guideOwner: "Admin (assignment)",
    },
    staff: {
      zhCheckId: "adoption_unassigned",
      zhGuide: "請管理員分派或改派負責人",
      enCheckId: "volunteer_job",
      enGuide: "Ask an administrator to fix the cause and retry",
      guideOwner: "Admin (staff can report)",
    },
    treasurer: {
      zhCheckId: "sponsorship_proof_pending",
      zhGuide: "請職員或管理員批核或拒絕憑證",
      enCheckId: "sponsorship_proof_pending",
      enGuide: "ask an administrator or staff member to approve or reject the proof",
      guideOwner: "Staff or admin",
    },
  } as const;

  for (const role of ["admin", "staff", "treasurer"] as const) {
    test(
      `${role} gets role-accurate Setup guides, keyboard recheck and page help in both languages`,
      async () => {
        const expectations = guideExpectations[role];
        const healthMethods: string[] = [];
        const mutationCalls: string[] = [];
        let rechecked = false;
        let recordingMutations = false;
        await page.route("**/api/admin/onboarding", (route) =>
          route.fulfill({
            json: {
              role,
              isNewAccount: false,
              started: false,
              completedStepIds: [],
              dismissed: false,
              allCompleted: false,
            },
          }),
        );
        await page.route("**/api/admin/setup-history", (route) =>
          route.fulfill({
            json: {
              items: [],
              checkedAt: new Date().toISOString(),
              complete: true,
              unavailableSources: [],
            },
          }),
        );
        await page.route("**/api/admin/setup-health", (route) => {
          healthMethods.push(route.request().method());
          if (route.request().method() !== "GET") {
            return route.fulfill({ status: 405, json: { error: "read only" } });
          }
          return route.fulfill({
            json: {
              checks: rechecked ? [] : setupChecksForRole(role),
              checkedAt: new Date().toISOString(),
            },
          });
        });
        await page.route("**/api/admin/payment-methods?*", (route) =>
          route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 25 } }),
        );
        page.on("request", (request) => {
          const url = new URL(request.url());
          if (
            recordingMutations &&
            url.pathname.startsWith("/api/admin/") &&
            !url.pathname.startsWith("/api/admin/session/") &&
            !["GET", "HEAD", "OPTIONS"].includes(request.method())
          ) {
            mutationCalls.push(`${request.method()} ${url.pathname}`);
          }
        });

        await page.setViewportSize({ width: 1280, height: 850 });
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        if (role === "admin") {
          await page.goto(`${APP}/admin/setup#setup-check-payment_methods`);
          await page.locator("#setup-check-payment_methods").waitFor();
          await page.waitForFunction(
            () => document.activeElement?.id === "setup-check-payment_methods",
          );
        } else {
          await page.goto(`${APP}/admin/setup`);
        }
        await page.getByRole("heading", { level: 1, name: "設定與檢查" }).waitFor();
        await page.getByRole("heading", { name: "需要處理", exact: true }).waitFor();

        recordingMutations = true;
        const zhCard = page.locator(`#setup-check-${expectations.zhCheckId}`);
        await zhCard.waitFor();
        const zhGuideSummary = zhCard.locator("details summary").first();
        await zhGuideSummary.focus();
        await page.keyboard.press("Enter");
        await zhCard.locator("details[open]").waitFor();
        expect(await zhCard.innerText()).toContain(expectations.zhGuide);
        if (role === "staff") {
          await page.locator("#setup-check-payment_methods details summary").first().click();
          await page.locator("#setup-check-payment_methods details[open]").waitFor();
          await page.locator("#setup-check-volunteer_job details summary").first().click();
          await page.locator("#setup-check-volunteer_job details[open]").waitFor();
          expect(await page.locator("#setup-check-payment_methods").innerText()).toContain(
            "你可準備或提交付款方式草稿",
          );
          expect(await page.locator("#setup-check-volunteer_job").innerText()).toContain(
            "管理員（職員可回報）",
          );
        }
        if (role === "treasurer") {
          await page.locator("#setup-check-sponsorship_followup details summary").first().click();
          await page.locator("#setup-check-sponsorship_followup details[open]").waitFor();
          expect(await page.locator("#setup-check-sponsorship_followup").innerText()).toContain(
            "請職員或管理員指派跟進人或完成配對",
          );
        }
        if (role === "admin") {
          await page.locator("#setup-check-volunteer_policy details summary").first().click();
          await page.locator("#setup-check-volunteer_policy details[open]").waitFor();
          expect(await page.locator("#setup-check-volunteer_policy").innerText()).toContain(
            "自動產生保持關閉",
          );
          expect(await page.locator("#setup-check-volunteer_generation").innerText()).toContain(
            "已關閉",
          );
          expect(await page.getByRole("button", { name: /自動產生|發布場次/ }).count()).toBe(0);
        }

        await page.setViewportSize({ width: 390, height: 844 });
        await page.evaluate(() => localStorage.setItem("hkscda-admin-language", "en"));
        await page.reload();
        await page.getByRole("heading", { level: 1, name: "Setup and checks" }).waitFor();
        await page.getByRole("heading", { name: "Needs attention", exact: true }).waitFor();
        const enCard = page.locator(`#setup-check-${expectations.enCheckId}`);
        await enCard.waitFor();
        await enCard.locator("details summary").first().focus();
        await page.keyboard.press("Enter");
        await enCard.locator("details[open]").waitFor();
        expect(await enCard.innerText()).toContain(expectations.enGuide);
        expect(await enCard.innerText()).toContain(expectations.guideOwner);

        const methodsCard = page.locator("#setup-check-payment_methods");
        rechecked = true;
        await methodsCard.getByRole("button", { name: "Recheck", exact: true }).click();
        await page.getByText("Checks refreshed.", { exact: true }).waitFor();
        await page.getByText("Nothing needs attention right now", { exact: true }).waitFor();
        await page.waitForFunction(() => document.activeElement?.id === "setup-attention-heading");
        expect(healthMethods.every((method) => method === "GET")).toBe(true);
        expect(healthMethods.length >= 3).toBe(true);
        expect(mutationCalls).toEqual([]);
        const zhWidths = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(zhWidths.document).toBeLessThanOrEqual(zhWidths.viewport + 1);

        await page.goto(`${APP}/admin/payment-methods`);
        const helpTrigger = page.getByText("How this page works", { exact: true });
        await helpTrigger.waitFor();
        await helpTrigger.focus();
        await page.keyboard.press("Enter");
        await page.getByText("How to use this page", { exact: true }).waitFor();
        if (role === "staff") {
          await page
            .getByText("You can prepare and submit draft payment-method changes", {
              exact: false,
            })
            .waitFor();
        } else {
          await page
            .getByText("With your role, you can use the main action on this page.", {
              exact: true,
            })
            .waitFor();
        }
        expect(
          await page
            .getByRole("link", { name: "Open the related check in Setup and checks", exact: true })
            .getAttribute("href"),
        ).toBe("/admin/setup#setup-check-payment_methods");
        await page.keyboard.press("Escape");
        await page.getByText("How to use this page", { exact: true }).waitFor({ state: "hidden" });
        expect(await helpTrigger.evaluate((element) => document.activeElement === element)).toBe(
          true,
        );
        expect(consoleErrors).toEqual([]);
      },
      TEST_TIMEOUT,
    );
  }

  test(
    "admin sees every Site content destination and QuickNav entry",
    async () => {
      await page.route("**/api/admin/content-review?*", (route) =>
        route.fulfill({ json: { items: [], total: 0 } }),
      );
      await page.route("**/api/admin/content?*", (route) =>
        route.fulfill({
          json: {
            items: [],
            total: 0,
            summary: { published: 0, drafts: 0, rescueStories: 0 },
          },
        }),
      );
      await page.route("**/api/admin/quick-nav/search?*", (route) => route.fulfill({ json: [] }));
      await page.setViewportSize({ width: 1280, height: 850 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content/site`);
      await page.getByRole("heading", { level: 1, name: "Site content" }).waitFor();
      const workspaceNav = page.getByRole("navigation", { name: "Workspace navigation" });
      expect(
        await workspaceNav
          .getByRole("link", { name: "Site content", exact: true })
          .getAttribute("aria-current"),
      ).toBe("page");
      for (const href of [
        "/admin/content/adoption",
        "/admin/content/adoption-guides",
        "/admin/content/adoption-impact",
        "/admin/content/about",
        "/admin/faq",
        "/admin/content/knowledge",
        "/admin/governance",
        "/admin/site/partner-logos",
      ]) {
        expect(await page.locator(`main a[href="${href}"]`).count(), href).toBe(1);
      }
      await page.keyboard.press("Control+K");
      const quickNav = page.getByRole("dialog");
      await quickNav.waitFor();
      await quickNav.getByRole("searchbox").fill("site content");
      await quickNav.getByRole("link", { name: "Site content", exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await quickNav.waitFor({ state: "hidden" });
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "staff sees Site content without governance at phone width",
    async () => {
      await page.route("**/api/admin/content-review?*", (route) =>
        route.fulfill({ json: { items: [], total: 0 } }),
      );
      await page.route("**/api/admin/content?*", (route) =>
        route.fulfill({
          json: {
            items: [],
            total: 0,
            summary: { published: 0, drafts: 0, rescueStories: 0 },
          },
        }),
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "zh"));
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content/site`);
      await page.getByRole("heading", { level: 1, name: "網站內容" }).waitFor();
      expect(
        await page
          .locator('nav a[aria-current="page"]')
          .filter({ hasText: "網站內容" })
          .first()
          .getAttribute("aria-current"),
      ).toBe("page");
      expect(await page.locator('main a[href="/admin/content/adoption"]').count()).toBe(1);
      expect(await page.locator('main a[href="/admin/governance"]').count()).toBe(0);
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer has no Content QuickNav entry and cannot open Site content",
    async () => {
      await page.route("**/api/admin/quick-nav/search?*", (route) => route.fulfill({ json: [] }));
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.locator('button[aria-label="Quick jump"]:visible').click();
      const financeQuickNav = page.getByRole("dialog");
      await financeQuickNav.waitFor();
      await financeQuickNav.getByRole("searchbox").fill("site content");
      await financeQuickNav
        .getByText("No matching tasks, pages, settings or records", { exact: true })
        .waitFor();
      expect(await financeQuickNav.locator('a[href="/admin/content/site"]').count()).toBe(0);
      await page.keyboard.press("Escape");
      await financeQuickNav.waitFor({ state: "hidden" });
      await page.goto(`${APP}/admin/content/site`);
      await page.waitForURL(/\/admin\/access-denied/);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "staff saves content from a filtered list, gets next and back, and loses continuation while dirty",
    async () => {
      await page.setViewportSize({ width: 1280, height: 850 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      const firstId = crypto.randomUUID();
      const secondId = crypto.randomUUID();
      const detail = (id: string, title: string) => ({
        id,
        slug: `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-fixture`,
        type: "event",
        title,
        subtitle: null,
        status: "draft",
        version: 1,
        contentClass: "verified",
        summary: "Fixture summary",
        body: "Fixture body",
        coverMediaId: null,
        coverImageUrl: null,
        publishedAt: null,
        ctaLabel: null,
        ctaUrl: null,
        seoTitle: null,
        seoDescription: null,
        ogTitle: null,
        ogDescription: null,
        storyProfile: null,
        latestPublicUpdate: null,
        links: [],
        media: [],
        updates: [],
        socialCopies: [],
        notificationDrafts: [],
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      });
      const first = detail(firstId, "First fixture draft");
      const second = detail(secondId, "Second fixture draft");
      const summaries = [first, second].map((item) => ({
        id: item.id,
        slug: item.slug,
        type: item.type,
        title: item.title,
        status: item.status,
        publishedAt: null,
        storyProfile: null,
        latestPublicUpdate: null,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      }));
      await page.route("**/api/admin/content?*", (route) =>
        route.fulfill({
          json: {
            items: summaries,
            total: summaries.length,
            summary: { published: 0, drafts: summaries.length, rescueStories: 0 },
          },
        }),
      );
      for (const item of [first, second]) {
        let current = { ...item };
        await page.route(`**/api/admin/content/${item.id}**`, async (route) => {
          const pathname = new URL(route.request().url()).pathname;
          if (pathname.endsWith("/revisions")) {
            return route.fulfill({ json: { revisions: [], nextBeforeVersion: null } });
          }
          if (route.request().method() === "PATCH") {
            const body = route.request().postDataJSON() as Record<string, unknown>;
            current = {
              ...current,
              ...(typeof body.title === "string" ? { title: body.title } : {}),
              version: current.version + 1,
            };
            return route.fulfill({ json: { content: current } });
          }
          return route.fulfill({ json: { content: current } });
        });
      }
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content?type=event&status=draft&page=2`);
      await page.locator(`a[href*="/admin/content/${firstId}"]`).first().click();
      await page.waitForURL((url) => url.pathname === `/admin/content/${firstId}`);
      const titleInput = page.locator("#content-panel-basic input").first();
      await titleInput.waitFor();
      expect(await titleInput.inputValue()).toBe("First fixture draft");
      await titleInput.fill("First saved content");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await page.getByText("Draft saved.", { exact: true }).waitFor();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Completion result",
      );
      const next = page.getByRole("button", { name: "Next item in this list", exact: true });
      await next.waitFor();
      await page.getByRole("button", { name: "Back to filtered list", exact: true }).waitFor();

      await titleInput.fill("Unsaved second edit");
      await completion.waitFor({ state: "hidden" });
      expect(
        await page.getByRole("button", { name: "Next item in this list", exact: true }).count(),
      ).toBe(0);
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await completion.waitFor();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Completion result",
      );
      const nextAgain = page.getByRole("button", {
        name: "Next item in this list",
        exact: true,
      });
      await nextAgain.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === `/admin/content/${secondId}`);
      expect(new URL(page.url()).searchParams.get("type")).toBe("event");
      expect(new URL(page.url()).searchParams.get("status")).toBe("draft");
      expect(new URL(page.url()).searchParams.get("page")).toBe("2");
      await page.locator("#content-panel-basic input").first().waitFor();
      expect(await page.locator("#content-panel-basic input").first().inputValue()).toBe(
        "Second fixture draft",
      );
      await page.locator("#content-panel-basic input").first().fill("Second saved content");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await completion.waitFor();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Completion result",
      );
      expect(
        await page.getByRole("button", { name: "Next item in this list", exact: true }).count(),
      ).toBe(0);
      const back = page.getByRole("button", { name: "Back to filtered list", exact: true });
      await back.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === "/admin/content");
      expect(new URL(page.url()).searchParams.get("type")).toBe("event");
      expect(new URL(page.url()).searchParams.get("status")).toBe("draft");
      expect(new URL(page.url()).searchParams.get("page")).toBe("2");
      await page.locator(`a[href*="/admin/content/${firstId}"]`).first().waitFor();
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "admin saves an animal from a filtered list and returns with the same filters",
    async () => {
      await page.setViewportSize({ width: 1280, height: 850 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      const fixtureAnimal = (name: string) => ({
        id: crypto.randomUUID(),
        type: "cat",
        name,
        name_en: name,
        gender: "female",
        age: "2 years",
        age_en: "2 years",
        description: null,
        description_en: null,
        notes: null,
        notes_en: null,
        public_profile: null,
        status: "available",
        adoption_eligible: true,
        sponsorship_eligible: false,
        retired_at: null,
        publication_state: "published",
        image_url: null,
        gallery: [],
        created_at: "2026-10-01T03:00:00+08:00",
        updated_at: "2026-10-01T03:00:00+08:00",
        code: "C-001",
      });
      const first = fixtureAnimal("First Fixture Cat");
      const second = fixtureAnimal("Second Fixture Cat");
      await page.route("**/api/admin/animals/list?*", (route) =>
        route.fulfill({ json: { animals: [first, second], total: 2, page: 2 } }),
      );
      await page.route("**/api/admin/animals/publication/", (route) => {
        const command = route.request().postDataJSON() as {
          kind?: string;
          animal_id?: string;
        };
        if (command.kind === "read") {
          const animal = command.animal_id === first.id ? first : second;
          return route.fulfill({ json: { animal, draft: null, versions: [] } });
        }
        return route.fulfill({ json: { kind: "saved", revision: 2 } });
      });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin?section=cat&status=available&page=2`);
      const firstLink = page.locator(`a[href*="/admin/animals/${first.id}/edit"]`).first();
      await firstLink.waitFor();
      await firstLink.click();
      await page.waitForURL((url) => url.pathname === `/admin/animals/${first.id}/edit`);
      const nameInput = page.locator("input[name=name]");
      await nameInput.waitFor();
      expect(await nameInput.inputValue()).toBe("First Fixture Cat");
      await nameInput.fill("First Saved Cat");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await page
        .getByText(
          "Draft saved. Preview it before publishing; the public information has not changed.",
          { exact: true },
        )
        .waitFor();
      const next = page.getByRole("button", { name: "Next item in this list", exact: true });
      await next.waitFor();
      await next.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === `/admin/animals/${second.id}/edit`);
      expect(new URL(page.url()).searchParams.get("section")).toBe("cat");
      expect(new URL(page.url()).searchParams.get("status")).toBe("available");
      expect(new URL(page.url()).searchParams.get("page")).toBe("2");
      await page.locator("input[name=name]").waitFor();
      expect(await page.locator("input[name=name]").inputValue()).toBe("Second Fixture Cat");
      await page.locator("input[name=name]").fill("Second Saved Cat");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await completion.waitFor();
      expect(
        await page.getByRole("button", { name: "Next item in this list", exact: true }).count(),
      ).toBe(0);
      const back = page.getByRole("button", { name: "Back to filtered list", exact: true });
      await back.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === "/admin");
      expect(new URL(page.url()).searchParams.get("section")).toBe("cat");
      expect(new URL(page.url()).searchParams.get("status")).toBe("available");
      expect(new URL(page.url()).searchParams.get("page")).toBe("2");
      await page.locator(`a[href*="/admin/animals/${first.id}/edit"]`).first().waitFor();
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer saves a supporter and acknowledges a manual donation without stealing dialog focus",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      const supporter = (id: string, name: string) => ({
        id,
        name,
        email: `${id}@example.test`,
        phone: null,
        language: "zh-HK",
        tags: [],
        roles: ["donor"],
        deletedAt: null,
        source: "admin_manual",
        createdAt: "2026-06-01T10:00:00Z",
        updatedAt: "2026-10-01T02:30:00Z",
        editVersion: 1,
        lastGiftAt: null,
        lastGiftAmountCents: null,
        lifetimeAmountCents: 0,
        donationCount: 0,
        receiptNeeded: false,
        emailConsent: null,
        whatsappConsent: null,
        donations: [],
        payments: [],
        receipts: [],
        consents: [],
        messages: [],
        auditLogs: [],
        volunteer: { registrations: [] },
        adoption: { profiles: [], cases: [], followups: [], successfulAdoptions: [] },
        timeline: [],
      });
      const first = supporter("sup-1", "First Fixture Supporter");
      const second = supporter("sup-2", "Second Fixture Supporter");
      const summaries = [first, second].map((item) => ({
        id: item.id,
        name: item.name,
        email: item.email,
        phone: item.phone,
        language: item.language,
        tags: item.tags,
        roles: item.roles,
        deletedAt: null,
        lastGiftAt: null,
        lastGiftAmountCents: null,
        lifetimeAmountCents: 0,
        donationCount: 0,
        receiptNeeded: false,
        emailConsent: null,
        whatsappConsent: null,
      }));
      await page.route("**/api/admin/supporters?*", (route) =>
        route.fulfill({ json: { supporters: summaries, total: summaries.length } }),
      );
      await page.route("**/api/admin/supporters/sup-1", (route) =>
        route.fulfill({
          json: {
            supporter: {
              ...first,
              phone: route.request().method() === "PATCH" ? "98765432" : first.phone,
            },
          },
        }),
      );
      await page.route("**/api/admin/supporters/sup-2", (route) =>
        route.fulfill({ json: { supporter: second } }),
      );
      await page.route("**/api/admin/donations/manual", (route) =>
        route.fulfill({
          json: {
            donationId: "donation-fixture",
            deliveryJobId: null,
            deliveryStatus: "not_required",
          },
        }),
      );
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/supporters?role=donor&page=2`);
      await page.locator('a[href*="/admin/supporters/sup-1"]').first().click();
      await page.waitForURL((url) => url.pathname === "/admin/supporters/sup-1");
      await page.getByRole("heading", { name: "First Fixture Supporter", exact: true }).waitFor();

      await page.getByText("More actions", { exact: true }).click();
      await page.getByRole("button", { name: "Manual donation", exact: true }).click();
      const donationDialog = page.getByRole("dialog");
      await donationDialog.waitFor();
      await donationDialog.locator("#manual-donation-amount").fill("100");
      await donationDialog
        .getByRole("button", { name: "Save manual donation", exact: true })
        .click();
      await donationDialog.getByText("Donation recorded", { exact: true }).waitFor();
      expect(await page.getByRole("region", { name: "Completion result" }).count()).toBe(0);
      expect(await page.getByText("Manual donation recorded.", { exact: true }).count()).toBe(0);
      await donationDialog
        .getByRole("status")
        .getByRole("button", { name: "Close", exact: true })
        .click();
      await donationDialog.waitFor({ state: "hidden" });
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await page.getByText("Manual donation recorded.", { exact: true }).waitFor();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Completion result",
      );
      const next = page.getByRole("button", { name: "Next item in this list", exact: true });
      await next.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === "/admin/supporters/sup-2");
      expect(new URL(page.url()).searchParams.get("role")).toBe("donor");
      expect(new URL(page.url()).searchParams.get("page")).toBe("2");
      await page.getByRole("heading", { name: "Second Fixture Supporter", exact: true }).waitFor();
      await page.getByRole("button", { name: "Edit supporter", exact: true }).click();
      const editDialog = page.getByRole("dialog");
      await editDialog.waitFor();
      await editDialog.locator("#supporter-phone").waitFor();
      await editDialog.locator("#supporter-phone").fill("98765432");
      await editDialog.getByRole("button", { name: "Save supporter", exact: true }).click();
      await editDialog.waitFor({ state: "hidden" });
      await page.getByText("Supporter details saved.", { exact: true }).waitFor();
      expect(
        await page.getByRole("button", { name: "Next item in this list", exact: true }).count(),
      ).toBe(0);
      const back = page.getByRole("button", { name: "Back to filtered list", exact: true });
      await back.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.pathname === "/admin/supporters");
      expect(new URL(page.url()).searchParams.get("role")).toBe("donor");
      expect(new URL(page.url()).searchParams.get("page")).toBe("2");
      await page.locator('a[href*="/admin/supporters/sup-1"]').first().waitFor();
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("workspace consolidation and keyboard navigation", () => {
  const activeText = () => page.evaluate(() => (document.activeElement?.textContent ?? "").trim());

  async function mockUnavailable(pattern: string) {
    await page.route(pattern, (route) =>
      route.fulfill({ status: 503, json: { error: "unavailable" } }),
    );
  }

  async function mockPaymentsApis() {
    await page.route("**/api/admin/payments?*", (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get("exception") === "manual") {
        return route.fulfill({ json: { payments: [], total: 0 } });
      }
      return route.fulfill({
        json: {
          payments: [],
          receipts: [],
          total: 0,
          summary: { awaitingReconcile: 0, awaitingReceipt: 0, confirmedAmountCents: 0 },
        },
      });
    });
    await page.route("**/api/admin/finance/activity", (route) =>
      route.fulfill({ json: { activity: [] } }),
    );
    await page.route("**/api/admin/finance/delivery-jobs?*", (route) =>
      route.fulfill({ json: { jobs: [], total: 0, page: 1, pageSize: 25 } }),
    );
    await page.route("**/api/admin/donations/imports", (route) =>
      route.fulfill({ json: { batches: [] } }),
    );
  }

  test(
    "admin keyboard-navigates the volunteer settings tools and adoption tabs",
    async () => {
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await mockUnavailable("**/api/admin/volunteers/**");
      await mockUnavailable("**/api/admin/adoptions/**");
      await mockUnavailable("**/api/admin/coordinator/**");
      await page.goto(`${APP}/admin/volunteers`);
      const nav = page.getByRole("navigation", { name: "工作區導覽", exact: true });
      await nav.waitFor();
      expect(
        (await nav.getByRole("link").allTextContents()).map((text) => text.trim()).slice(0, 4),
      ).toEqual(["今日", "排班", "人員", "設定"]);

      await nav.getByRole("link", { name: "今日", exact: true }).focus();
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("排班");
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("人員");
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("設定");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/volunteers\/settings$/);
      expect(
        await page.getByRole("link", { name: "設定", exact: true }).getAttribute("aria-current"),
      ).toBe("page");
      expect(
        (
          await page
            .getByRole("group", { name: "工作區頁面", exact: true })
            .getByRole("link")
            .allTextContents()
        )
          .map((text) => text.trim())
          .slice(0, 2),
      ).toEqual(["場次政策", "全日配額"]);

      const advanced = page.locator("summary", { hasText: "進階工具" });
      await advanced.waitFor();
      expect(await page.getByRole("link", { name: "政策模擬", exact: true }).isVisible()).toBe(
        false,
      );
      await advanced.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("link", { name: "政策模擬", exact: true }).waitFor({ state: "visible" });
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("級別評核");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/volunteers\/assessments$/);
      expect(
        await page
          .getByRole("link", { name: "級別評核", exact: true })
          .getAttribute("aria-current"),
      ).toBe("page");
      expect(
        await page.getByRole("link", { name: "設定", exact: true }).getAttribute("aria-current"),
      ).toBe("page");

      await page.goto(`${APP}/admin/applications`);
      const adoptionNav = page.getByRole("navigation", { name: "工作區導覽", exact: true });
      await adoptionNav.waitFor();
      expect(
        (await adoptionNav.getByRole("link").allTextContents()).map((text) => text.trim()),
      ).toEqual(["申請", "收件箱", "工作跟進", "手動建案", "領養人", "報表紀錄"]);
      expect(await page.getByText("處理申請個案、領養配對與工作跟進。").count()).toBe(0);
      await adoptionNav.getByRole("link", { name: "申請", exact: true }).focus();
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("收件箱");
    },
    TEST_TIMEOUT,
  );

  test(
    "staff sees only operational volunteer tabs and no finance tools at mobile width",
    async () => {
      await mockPaymentsApis();
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await mockUnavailable("**/api/admin/volunteers/**");
      await mockUnavailable("**/api/admin/internships**");
      await page.goto(`${APP}/admin/volunteers`);
      const nav = page.getByRole("navigation", { name: "工作區導覽", exact: true });
      await nav.waitFor();
      expect(
        (await nav.getByRole("link").allTextContents()).map((text) => text.trim()).slice(0, 3),
      ).toEqual(["今日", "排班", "人員"]);
      expect(await nav.getByRole("link", { name: "設定", exact: true }).count()).toBe(0);
      expect(await page.getByText("進階工具", { exact: true }).count()).toBe(0);
      expect(await page.getByRole("link", { name: "政策模擬", exact: true }).count()).toBe(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      ).toBe(true);

      await nav.getByRole("link", { name: "今日", exact: true }).focus();
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("排班");
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("人員");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/volunteers\/people(?:\?.*)?$/);
      await page.getByRole("link", { name: "義工名冊", exact: true }).waitFor();
      expect(await page.getByRole("link", { name: "設定", exact: true }).count()).toBe(0);

      await page.goto(`${APP}/admin/internships`);
      await page.getByRole("link", { name: "實習計劃", exact: true }).waitFor();
      expect(
        await page.getByRole("link", { name: "人員", exact: true }).getAttribute("aria-current"),
      ).toBe("page");
      expect(
        await page
          .getByRole("link", { name: "實習計劃", exact: true })
          .getAttribute("aria-current"),
      ).toBe("page");

      await page.goto(`${APP}/admin/content/pages`);
      await page.getByRole("heading", { name: "頁面", level: 1 }).waitFor();
      expect(await page.locator('main a[href="/admin/governance"]').count()).toBe(0);
      expect(await page.locator('main a[href="/admin/content/adoption"]').count()).toBe(0);
      await page.goto(`${APP}/admin/content/site`);
      await page.getByRole("heading", { name: "網站內容", level: 1 }).waitFor();
      expect(await page.locator('main a[href="/admin/governance"]').count()).toBe(0);
      expect(await page.locator('main a[href="/admin/content/adoption"]').count()).toBe(1);

      await page.goto(`${APP}/admin/payments`);
      await page.getByRole("heading", { name: "收款", level: 1 }).waitFor();
      await page.getByText("沒有收款紀錄", { exact: true }).waitFor();
      expect(await page.getByRole("navigation", { name: "收款頁面", exact: true }).count()).toBe(0);
      expect(await page.getByRole("region", { name: "待處理收款", exact: true }).count()).toBe(0);
      expect(await page.getByText("相關頁面", { exact: true }).count()).toBe(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer keyboard-switches payment exceptions, records and tools",
    async () => {
      await mockPaymentsApis();
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/payments`);
      await page.getByRole("heading", { name: "收款", level: 1 }).waitFor();
      const tabs = page.getByRole("navigation", { name: "收款頁面", exact: true });
      await tabs.waitFor();
      expect((await tabs.getByRole("link").allTextContents()).map((text) => text.trim())).toEqual([
        "待處理收款",
        "款項紀錄",
        "財務工具",
      ]);
      await page.getByRole("region", { name: "待處理收款", exact: true }).waitFor();
      await page.getByText("沒有待確認的手動收款。", { exact: true }).waitFor();
      expect(await page.getByText("最近收款活動", { exact: true }).isVisible()).toBe(false);

      await tabs.getByRole("link", { name: "待處理收款", exact: true }).focus();
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("款項紀錄");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/payments\?view=records$/);
      await page.getByText("沒有收款紀錄", { exact: true }).waitFor();
      expect(await page.getByRole("region", { name: "待處理收款", exact: true }).count()).toBe(0);

      await tabs.getByRole("link", { name: "款項紀錄", exact: true }).focus();
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("財務工具");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/payments\?view=tools$/);
      const related = page.getByRole("region", { name: "相關頁面", exact: true });
      await related.getByRole("heading", { name: "相關頁面", exact: true }).waitFor();
      expect(
        await related.getByRole("link", { name: "付款方式設定", exact: true }).getAttribute("href"),
      ).toBe("/admin/payment-methods");
      expect(
        await related
          .getByRole("link", { name: "助養收款及配對", exact: true })
          .getAttribute("href"),
      ).toBe("/admin/sponsorships");
      expect(
        await related.getByRole("link", { name: "支持者", exact: true }).getAttribute("href"),
      ).toBe("/admin/supporters");
      await page.getByRole("heading", { name: "對帳及匯入工具", exact: true }).waitFor();

      await page.goto(`${APP}/admin?section=payments#manual-confirmations`);
      await page.getByRole("region", { name: "待處理收款", exact: true }).waitFor();
      await page.getByText("沒有待確認的手動收款。", { exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    "admin keyboard-navigates the content hub pages, library and review queue",
    async () => {
      await page.route("**/api/admin/content-review?*", (route) =>
        route.fulfill({ json: { items: [], total: 0 } }),
      );
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content/pages`);
      await page.getByRole("heading", { name: "頁面", level: 1 }).waitFor();
      const nav = page.getByRole("navigation", { name: "工作區導覽", exact: true });
      await nav.waitFor();
      expect((await nav.getByRole("link").allTextContents()).map((text) => text.trim())).toEqual([
        "頁面",
        "文件與媒體",
        "待處理",
        "網站內容",
      ]);
      expect(await page.locator('main a[href="/admin/content/adoption"]').count()).toBe(0);
      expect(await page.locator('main a[href="/admin/governance"]').count()).toBe(0);
      expect(await page.locator('main a[href="/admin/content/documents"]').count()).toBe(0);

      await nav.getByRole("link", { name: "頁面", exact: true }).focus();
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("文件與媒體");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/content\/library$/);
      await page.getByRole("heading", { name: "文件與媒體", level: 1 }).waitFor();
      expect(await page.locator('main a[href="/admin/content/documents"]').count()).toBe(1);
      expect(await page.locator('main a[href="/admin/content/annual-reports"]').count()).toBe(1);
      expect(await page.locator('main a[href="/admin/site/partner-logos"]').count()).toBe(0);

      await nav.getByRole("link", { name: "文件與媒體", exact: true }).focus();
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("待處理");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/content\?.*quality=expired/);
      await page.getByRole("heading", { name: "發布日期待審", level: 1 }).waitFor();
      expect(
        await nav.getByRole("link", { name: "待處理", exact: true }).getAttribute("aria-current"),
      ).toBe("page");
      expect(await page.getByText("沒有符合條件的內容。", { exact: true }).count()).toBe(1);
      expect(await nav.getByRole("link").count()).toBe(4);
      await nav.getByRole("link", { name: "待處理", exact: true }).focus();
      await page.keyboard.press("Tab");
      expect(await activeText()).toBe("網站內容");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/content\/site$/);
      await page.getByRole("heading", { name: "網站內容", level: 1 }).waitFor();
      expect(await page.locator('main a[href="/admin/content/adoption"]').count()).toBe(1);
      expect(await page.locator('main a[href="/admin/governance"]').count()).toBe(1);
      expect(await page.locator('main a[href="/admin/site/partner-logos"]').count()).toBe(1);
      expect(await page.locator('main a[href="/admin/content/documents"]').count()).toBe(0);
      expect(
        await page
          .getByRole("navigation", { name: "後台主要導覽", exact: true })
          .getByRole("link", { name: "網站內容", exact: true })
          .getAttribute("href"),
      ).toBe("/admin/content/pages");
    },
    TEST_TIMEOUT,
  );
});

describe("sprint 5b actionable queues and saved views", () => {
  async function mockPaymentRoutes(payers: Record<string, unknown>[] = []) {
    await page.route("**/api/admin/payments?*", (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get("exception") === "manual") {
        return route.fulfill({ json: { payments: payers, total: payers.length } });
      }
      return route.fulfill({
        json: {
          payments: [],
          receipts: [],
          total: 0,
          summary: { awaitingReconcile: 0, awaitingReceipt: 0, confirmedAmountCents: 0 },
        },
      });
    });
    await page.route("**/api/admin/finance/activity", (route) =>
      route.fulfill({ json: { activity: [] } }),
    );
    await page.route("**/api/admin/finance/delivery-jobs?*", (route) =>
      route.fulfill({ json: { jobs: [], total: 0, page: 1, pageSize: 25 } }),
    );
    await page.route("**/api/admin/donations/imports", (route) =>
      route.fulfill({ json: { batches: [] } }),
    );
  }

  test(
    "dashboard clear-today starts manual payment focus and remembers progress",
    async () => {
      const cards = [
        {
          key: "payment_pending",
          label: "待對帳款項",
          guidance: "核對付款證據及對帳資料，再逐筆確認款項。",
          href: "/admin?section=payments#manual-confirmations",
          metric: { state: "ready", count: 2, oldestAt: "2026-12-18T02:00:00Z" },
        },
        {
          key: "content_expired",
          label: "已過期內容",
          guidance: "檢查過期內容及公開影響，再安排更新。",
          href: "/admin/content?quality=expired&backlog=content",
          metric: { state: "ready", count: 0, oldestAt: null },
        },
        {
          key: "animal_missing_photo",
          label: "待補相片動物",
          guidance: "補上已核實的動物相片及資料，再交內容審核。",
          href: "/admin?section=cat&missingPhoto=true&combined=true&backlog=photo",
          metric: { state: "ready", count: 1, oldestAt: "2026-12-18T02:00:00Z" },
        },
      ];
      const personal = {
        role: "admin",
        myCases: { state: "ready", count: 0, items: [] },
        myFollowups: { state: "ready", count: 0, items: [] },
        urgentFollowups: { state: "ready", count: 0, items: [] },
        waitingOnMe: { state: "ready", count: 0, items: [] },
        activityTrail: { state: "ready", count: 0, items: [] },
        completedToday: { state: "ready", total: 0, categories: [] },
      };
      const payers = ["Fixture payer A", "Fixture payer B"].map((name, index) => ({
        id: `payment-focus-${index + 1}`,
        provider: "manual",
        provider_ref: null,
        status: "pending",
        amount_cents: 1000 * (index + 1),
        bank_reference: null,
        created_at: "2026-12-18T02:00:00Z",
        donation: {
          id: `donation-focus-${index + 1}`,
          status: "pending",
          purpose: "general",
          receipt_requested: false,
          supporter: { name },
        },
      }));
      await page.route("**/api/admin/task-overview", (route) =>
        route.fulfill({ json: { cards, personal } }),
      );
      await mockPaymentRoutes(payers);
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByText("今日清單", { exact: true }).waitFor();
      await page.getByText("2 個隊列有待辦 · 1 個隊列已清空", { exact: true }).waitFor();
      const paymentCard = page.locator("article").filter({ hasText: "待對帳款項" });
      const focusLink = paymentCard.getByRole("link", { name: "立即處理", exact: true });
      expect(await focusLink.getAttribute("href")).toBe("/admin/payments?backlog=payment");
      await focusLink.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/payments\?backlog=payment/);
      await page.getByRole("heading", { name: "收款", level: 1 }).waitFor();
      await page.getByRole("heading", { name: "清理今日待確認收款", exact: true }).waitFor();
      await page.getByText("Fixture payer A", { exact: true }).waitFor();
      await page.getByText("尚餘 2 項", { exact: true }).waitFor();
      await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
      await page.getByText("Fixture payer B", { exact: true }).waitFor();
      await page.getByText("尚餘 1 項", { exact: true }).waitFor();
      await page.getByRole("button", { name: "重頭審閱已跳過的項目", exact: true }).click();
      await page.getByText("Fixture payer A", { exact: true }).waitFor();
      await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
      await page.goto(`${APP}/admin/tasks`);
      const resume = page.getByRole("link", { name: "繼續確認手動收款", exact: true });
      await resume.waitFor();
      expect(await resume.getAttribute("href")).toBe("/admin/payments?backlog=payment");
    },
    TEST_TIMEOUT,
  );

  test(
    "content hub counts open scheduled focus and Quick Jump shows hubs and recent pages",
    async () => {
      const scheduledId = "11111111-1111-4111-8111-111111111111";
      await page.route("**/api/admin/content-review?*", (route) => {
        const quality = new URL(route.request().url()).searchParams.get("quality");
        if (quality === "scheduled") {
          return route.fulfill({
            json: {
              items: [
                {
                  entity_kind: "content",
                  entity_id: scheduledId,
                  revision_key: "r1",
                  title: "Fixture scheduled item",
                  publication_state: "published",
                  classification: "approved",
                  evidence: null,
                  effective_from: "2026-12-21T02:00:00Z",
                  effective_until: null,
                  content_class: "verified",
                },
              ],
              total: 1,
            },
          });
        }
        return route.fulfill({ json: { items: [], total: 2 } });
      });
      await page.route("**/api/admin/content?*", (route) => {
        const params = new URL(route.request().url()).searchParams;
        if (params.get("status") === "draft") {
          return route.fulfill({ json: { items: [], total: 3 } });
        }
        return route.fulfill({
          json: { items: [], total: 0, summary: { published: 0, drafts: 0, rescueStories: 0 } },
        });
      });
      await page.route(`**/api/admin/content/${scheduledId}`, (route) =>
        route.fulfill({
          json: {
            content: {
              id: scheduledId,
              title: "Fixture scheduled item",
              summary: "Fixture scheduled body",
              body: "Fixture scheduled body",
              status: "published",
              version: 1,
              effectiveFrom: "2026-12-21T02:00:00Z",
              effectiveUntil: null,
              contentClass: "verified",
              sourceReference: null,
              contentOwner: null,
            },
          },
        }),
      );
      await page.route("**/api/admin/task-overview", (route) =>
        route.fulfill({ json: { cards: [] } }),
      );
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content/pages`);
      await page.getByRole("heading", { name: "頁面", level: 1 }).waitFor();
      const summary = page.getByRole("region", { name: "待處理內容", exact: true });
      await summary.waitFor();
      const expiredTile = summary.locator('a[href*="quality=expired"]');
      const scheduledTile = summary.locator('a[href*="quality=scheduled"]');
      const draftTile = summary.locator('a[href*="status=draft"]');
      await expiredTile.waitFor();
      expect(await expiredTile.innerText()).toContain("2");
      expect(await expiredTile.innerText()).toContain("處理最舊項目");
      expect(await scheduledTile.innerText()).toContain("1");
      expect(await draftTile.innerText()).toContain("3");
      expect(await scheduledTile.getAttribute("href")).toContain("backlog=content");
      await scheduledTile.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/content\?.*quality=scheduled/);
      await page.getByRole("heading", { name: "清理今日已排期內容", level: 1 }).waitFor();
      await page.getByText("Fixture scheduled item", { exact: true }).waitFor();
      await page.getByRole("button", { name: "更改發布日期", exact: true }).waitFor();
      await page.getByRole("button", { name: "更新內容", exact: true }).waitFor();

      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("button", { name: "快速前往", exact: true }).first().waitFor();
      await page.keyboard.press("Control+k");
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      for (const text of [
        "立即處理",
        "待審閱",
        "設定",
        "快捷動作",
        "新增動物",
        "手動建案",
        "新增內容",
        "文件與媒體",
      ]) {
        expect((await dialog.getByText(text, { exact: true }).count()) > 0).toBe(true);
      }
      expect((await dialog.getByText("首頁伙伴標誌", { exact: true }).count()) > 0).toBe(true);
      expect((await dialog.getByText("常見問題", { exact: true }).count()) > 0).toBe(true);
      const quickInput = dialog.getByRole("searchbox");
      await quickInput.fill("文件與媒體");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/content\/library$/);
      await page.getByRole("heading", { name: "文件與媒體", level: 1 }).waitFor();
      await dialog.waitFor({ state: "hidden" });
      await page.keyboard.press("Control+k");
      const reopened = page.getByRole("dialog");
      await reopened.getByText("最近開啟", { exact: true }).waitFor();
      expect((await reopened.getByRole("link", { name: /文件與媒體/ }).count()) > 0).toBe(true);
      await page.keyboard.press("Escape");
      await reopened.waitFor({ state: "hidden" });
    },
    TEST_TIMEOUT,
  );

  test(
    "saved filters round-trip on content, payments, animals and volunteer tasks",
    async () => {
      await mockPaymentRoutes();
      await page.route("**/api/admin/content?*", (route) =>
        route.fulfill({
          json: { items: [], total: 0, summary: { published: 0, drafts: 0, rescueStories: 0 } },
        }),
      );
      await page.route("**/api/admin/animals/list?*", (route) =>
        route.fulfill({ json: { animals: [], total: 0 } }),
      );
      await page.route("**/api/admin/volunteers/tasks", (route) =>
        route.fulfill({
          json: {
            tasks: [],
            pending: [],
            notifications: [],
            pendingCounts: { upcoming: 0, overdue: 0, total: 0, asOf: "2026-12-19T00:00:00Z" },
            page: 1,
            pageSize: 25,
            filteredTotal: 0,
          },
        }),
      );
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);

      await page.goto(`${APP}/admin/content?status=draft`);
      await page.locator('select[aria-label="狀態"]').waitFor();
      expect(await page.locator('select[aria-label="狀態"]').inputValue()).toBe("draft");
      await page.getByRole("button", { name: "儲存篩選", exact: true }).click();
      await page.getByText("已儲存目前的篩選。", { exact: true }).waitFor();
      const contentPreset = await page.evaluate(() =>
        Object.entries(sessionStorage)
          .filter(([key]) => key.includes(".saved-filters.content."))
          .map(([, value]) => value)
          .join("|"),
      );
      expect(contentPreset).toContain("status=draft");
      expect(contentPreset.includes("q=")).toBe(false);
      await page.goto(`${APP}/admin/content`);
      await page.getByRole("button", { name: "套用已儲存篩選", exact: true }).click();
      await page.waitForFunction(
        () => new URL(location.href).searchParams.get("status") === "draft",
      );
      expect(await page.locator('select[aria-label="狀態"]').inputValue()).toBe("draft");

      await page.goto(`${APP}/admin/payments?view=records&pstatus=pending`);
      await page.getByRole("button", { name: "儲存篩選", exact: true }).waitFor();
      await page.waitForTimeout(500);
      await page.getByRole("button", { name: "儲存篩選", exact: true }).click();
      await page.getByText("已儲存目前的篩選。", { exact: true }).waitFor();
      const paymentPreset = await page.evaluate(() =>
        Object.entries(sessionStorage)
          .filter(([key]) => key.includes(".saved-filters.payments."))
          .map(([, value]) => value)
          .join("|"),
      );
      expect(paymentPreset).toContain("pstatus=pending");
      await page.goto(`${APP}/admin/payments?view=records`);
      await page.getByRole("button", { name: "套用已儲存篩選", exact: true }).click();
      await page.waitForFunction(
        () => new URL(location.href).searchParams.get("pstatus") === "pending",
      );

      await page.goto(`${APP}/admin?section=cat&status=available`);
      await page.getByRole("button", { name: "儲存篩選", exact: true }).waitFor();
      await page.getByRole("button", { name: "儲存篩選", exact: true }).click();
      await page.getByText("已儲存目前的篩選。", { exact: true }).waitFor();
      await page.goto(`${APP}/admin?section=cat`);
      await page.getByRole("button", { name: "套用已儲存篩選", exact: true }).click();
      await page.waitForFunction(
        () => new URL(location.href).searchParams.get("status") === "available",
      );

      await page.goto(`${APP}/admin/volunteers/tasks?pending_scope=overdue`);
      await page.getByRole("button", { name: "儲存篩選", exact: true }).waitFor();
      await page.waitForFunction(
        () =>
          document
            .querySelector('[role="group"][aria-label="待審批範圍"] button[aria-pressed="true"]')
            ?.textContent?.includes("逾期未處理") ?? false,
      );
      await page.getByRole("button", { name: "儲存篩選", exact: true }).click();
      await page.getByText("已儲存目前的篩選。", { exact: true }).waitFor();
      await page.goto(`${APP}/admin/volunteers/tasks?pending_scope=all`);
      await page.getByRole("button", { name: "套用已儲存篩選", exact: true }).click();
      await page.waitForFunction(
        () => new URL(location.href).searchParams.get("pending_scope") === "overdue",
      );
    },
    TEST_TIMEOUT,
  );
});

describe("sprint 6a focus flows, previews, filters and pinned views", () => {
  const emptyPersonal = (role: "admin" | "staff" | "treasurer"): Record<string, unknown> => ({
    role,
    myCases: { state: "ready", count: 0, items: [] },
    myFollowups: { state: "ready", count: 0, items: [] },
    urgentFollowups: { state: "ready", count: 0, items: [] },
    waitingOnMe: { state: "ready", count: 0, items: [] },
    activityTrail: { state: "ready", count: 0, items: [] },
    completedToday: { state: "ready", total: 0, categories: [] },
  });

  async function mockTaskOverview(
    cards: unknown[] = [],
    role: "admin" | "staff" | "treasurer" = "admin",
    personal = emptyPersonal(role),
  ) {
    await page.route("**/api/admin/task-overview", (route) =>
      route.fulfill({ json: { cards, personal } }),
    );
  }

  async function mockAnimalList() {
    await page.route("**/api/admin/animals/list?*", (route) =>
      route.fulfill({ json: { animals: [], total: 0 } }),
    );
  }

  async function mockPayments() {
    await page.route("**/api/admin/payments?*", (route) =>
      route.fulfill({
        json: {
          payments: [],
          receipts: [],
          total: 0,
          summary: { awaitingReconcile: 0, awaitingReceipt: 0, confirmedAmountCents: 0 },
        },
      }),
    );
    await page.route("**/api/admin/finance/activity", (route) =>
      route.fulfill({ json: { activity: [] } }),
    );
    await page.route("**/api/admin/finance/delivery-jobs?*", (route) =>
      route.fulfill({ json: { jobs: [], total: 0, page: 1, pageSize: 25 } }),
    );
    await page.route("**/api/admin/donations/imports", (route) =>
      route.fulfill({ json: { batches: [] } }),
    );
  }

  for (const role of ["admin", "staff"] as const) {
    test(
      `Sprint 6A ${role} clears content drafts one at a time without publishing`,
      async () => {
        const first = crypto.randomUUID();
        const second = crypto.randomUUID();
        const stamp = "2026-12-18T02:00:00Z";
        const drafts = [
          {
            id: first,
            slug: "s6a-draft-one",
            title: "Fixture draft one",
            subtitle: null,
            summary: "First draft summary",
            coverMediaId: null,
            coverImageUrl: null,
            status: "draft",
            type: "event",
            publishedAt: null,
            ctaLabel: null,
            ctaUrl: null,
            storyProfile: null,
            latestPublicUpdate: null,
            createdAt: stamp,
            updatedAt: stamp,
          },
          {
            id: second,
            slug: "s6a-draft-two",
            title: "Fixture draft two",
            subtitle: null,
            summary: "Second draft summary",
            coverMediaId: null,
            coverImageUrl: null,
            status: "draft",
            type: "event",
            publishedAt: null,
            ctaLabel: null,
            ctaUrl: null,
            storyProfile: null,
            latestPublicUpdate: null,
            createdAt: stamp,
            updatedAt: stamp,
          },
        ];
        await page.route("**/api/admin/content?*", (route) =>
          route.fulfill({
            json: {
              items: drafts,
              total: drafts.length,
              summary: { published: 0, drafts: drafts.length, rescueStories: 0 },
            },
          }),
        );
        await mockTaskOverview();
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin/content?status=draft&backlog=draft`);
        await page.getByRole("heading", { name: "清理今日內容草稿", exact: true }).waitFor();
        await page.getByText("Fixture draft one", { exact: true }).waitFor();
        await page.getByRole("button", { name: "檢視／編輯草稿", exact: true }).waitFor();
        const skip = page.getByRole("button", { name: "暫時跳過", exact: true });
        await skip.focus();
        await page.keyboard.press("Enter");
        await page.getByText("Fixture draft two", { exact: true }).waitFor();
        await page
          .getByRole("button", { name: "重頭審閱已跳過的草稿", exact: true })
          .press("Enter");
        await page.getByText("Fixture draft one", { exact: true }).waitFor();
        await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
        await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
        await page
          .getByText("本頁草稿已全部跳過，請查看下一頁或重新開始。", { exact: true })
          .waitFor();
      },
      TEST_TIMEOUT,
    );

    test(
      `Sprint 6A ${role} clears pending volunteer registrations and keeps return context`,
      async () => {
        const first = crypto.randomUUID();
        const second = crypto.randomUUID();
        const activityId = crypto.randomUUID();
        const stamp = "2026-12-18T02:00:00Z";
        const pending = [
          {
            id: first,
            activity_id: activityId,
            contact_name: "Fixture volunteer A",
            title: "Fixture shelter shift",
            starts_at: stamp,
            ends_at: "2026-12-18T04:00:00Z",
            location: "Fixture shelter",
            participant_count: 1,
            capacity: 5,
            approved_participants: 1,
            remaining_capacity: 4,
          },
          {
            id: second,
            activity_id: activityId,
            contact_name: "Fixture volunteer B",
            title: "Fixture shelter shift",
            starts_at: stamp,
            ends_at: "2026-12-18T04:00:00Z",
            location: "Fixture shelter",
            participant_count: 2,
            capacity: 5,
            approved_participants: 1,
            remaining_capacity: 4,
          },
        ];
        await page.route("**/api/admin/volunteers/tasks", (route) =>
          route.fulfill({
            json: {
              tasks: [],
              pending,
              notifications: [],
              pendingCounts: {
                upcoming: 0,
                overdue: 0,
                total: pending.length,
                asOf: stamp,
              },
              page: 1,
              pageSize: 25,
              filteredTotal: pending.length,
            },
          }),
        );
        await mockTaskOverview();
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin/volunteers/tasks?pending_scope=all&backlog=volunteer`);
        await page
          .getByRole("heading", { name: "清理今日待審批義工報名", exact: true })
          .first()
          .waitFor();
        await page.getByText("Fixture volunteer A", { exact: true }).waitFor();
        const process = page.getByRole("link", { name: "查看／處理申請", exact: true });
        const href = await process.getAttribute("href");
        expect(href).toContain(`/admin/volunteers/registrations/${first}`);
        expect(href).toContain("backlog=volunteer");
        expect(href).toContain("return_from=tasks");
        await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
        await page.getByText("Fixture volunteer B", { exact: true }).waitFor();
        await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
        await page
          .getByText("本頁報名已全部跳過，請查看下一頁或重新開始。", { exact: true })
          .waitFor();
        await page.getByRole("button", { name: "重頭審閱已跳過的報名", exact: true }).click();
        await page.getByText("Fixture volunteer A", { exact: true }).waitFor();
      },
      TEST_TIMEOUT,
    );

    test(
      `Sprint 6A ${role} access to media repair focus matches the role`,
      async () => {
        let writes = 0;
        const failed = [
          {
            kind: "animal",
            itemId: "animal-path-1",
            entityId: "animal-entity-1",
            status: "failed",
            attempts: 3,
            nextRetryAt: null,
            lastErrorCode: "E_TIMEOUT",
            createdAt: "2026-12-18T02:00:00Z",
          },
          {
            kind: "content",
            itemId: "content-path-2",
            entityId: "content-entity-2",
            status: "failed",
            attempts: 1,
            nextRetryAt: null,
            lastErrorCode: "E_COPY",
            createdAt: "2026-12-18T03:00:00Z",
          },
        ];
        await mockAnimalList();
        await page.route("**/api/admin/media-repairs", (route) => {
          if (route.request().method() === "POST") {
            writes++;
            return route.fulfill({ json: { retried: true } });
          }
          return route.fulfill({
            json: {
              pending: 0,
              claimed: 0,
              failed: failed.length,
              oldestAgeSeconds: 600,
              items: failed,
            },
          });
        });
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        if (role === "staff") {
          await page.goto(`${APP}/admin?section=cat&backlog=media`);
          await page
            .getByRole("alert")
            .filter({ hasText: "只有管理員可以處理公開媒體修復。" })
            .waitFor();
          expect(writes).toBe(0);
          return;
        }
        await page.goto(`${APP}/admin?section=cat&backlog=media`);
        await page
          .getByRole("heading", { name: "清理今日公開媒體修復失敗", exact: true })
          .waitFor();
        await page.getByText("動物相片 · 需要人手跟進", { exact: true }).waitFor();
        await page.getByRole("button", { name: "覆核並重試", exact: true }).press("Enter");
        await page.getByLabel("已修復原因及重試理由").waitFor();
        await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
        await page.getByText("文章相片 · 需要人手跟進", { exact: true }).waitFor();
        await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
        await page
          .getByText("本頁修復項目已全部跳過，請重新載入或重新開始。", { exact: true })
          .waitFor();
        await page.getByRole("button", { name: "重頭審閱已跳過的修復項目", exact: true }).click();
        await page.getByText("動物相片 · 需要人手跟進", { exact: true }).waitFor();
        expect(writes).toBe(0);
      },
      TEST_TIMEOUT,
    );
  }

  for (const role of ["admin", "treasurer", "staff"] as const) {
    test(
      `Sprint 6A ${role} sponsorship proof focus respects role and does not approve on open`,
      async () => {
        const first = crypto.randomUUID();
        const second = crypto.randomUUID();
        const stamp = "2026-12-18T02:00:00Z";
        const pledges = [
          {
            id: first,
            supporterId: crypto.randomUUID(),
            supporterName: "Fixture sponsor A",
            supporterEmail: null,
            monthlyTier: "100",
            amountCents: 10000,
            currency: "HKD",
            language: "zh-HK",
            status: "provisional",
            createdAt: stamp,
            updatedAt: stamp,
          },
          {
            id: second,
            supporterId: crypto.randomUUID(),
            supporterName: "Fixture sponsor B",
            supporterEmail: null,
            monthlyTier: "100",
            amountCents: 10000,
            currency: "HKD",
            language: "zh-HK",
            status: "provisional",
            createdAt: stamp,
            updatedAt: stamp,
          },
        ];
        let writes = 0;
        await page.route("**/api/admin/sponsorships/pledges?*", (route) =>
          route.fulfill({ json: { pledges, total: pledges.length } }),
        );
        await page.route(`**/api/admin/sponsorships/pledges/${first}`, (route) => {
          if (route.request().method() !== "GET") {
            writes++;
            return route.fulfill({ status: 500, json: { error: "mutations disabled" } });
          }
          const proof = {
            revision: 1,
            id: crypto.randomUUID(),
            pledgeId: first,
            storagePath: null,
            fileName: null,
            fileType: null,
            fileSize: null,
            paymentMethod: "fps",
            reference: "FIXTURE-PROOF",
            amountCents: 10000,
            paymentDate: "2026-12-18",
            reviewStatus: "pending",
            source: "public",
            reviewedBy: null,
            reviewedAt: null,
            reviewNote: null,
            createdAt: stamp,
          };
          return route.fulfill({
            json: {
              pledge: {
                ...pledges[0],
                notes: null,
                supporterPhone: null,
                contactSubmission: null,
                preferences: [],
                proofHistory: [proof],
                currentProof: proof,
                periods: [],
                assignments: [],
                needsAnimal: false,
                recentAuditLog: [],
              },
            },
          });
        });
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin/sponsorships?proof=pending&backlog=proof`);
        if (role === "staff") {
          await page
            .getByRole("alert")
            .filter({ hasText: "只有管理員或財務人員可以核實助養憑證。" })
            .waitFor();
          expect(await page.getByRole("button", { name: "開啟憑證及承諾" }).count()).toBe(0);
          expect(writes).toBe(0);
          return;
        }
        await page.getByRole("heading", { name: "清理今日待核實助養憑證", exact: true }).waitFor();
        await page.getByText("Fixture sponsor A", { exact: true }).waitFor();
        await page.getByRole("button", { name: "開啟憑證及承諾", exact: true }).press("Enter");
        await page.getByText("承諾詳情", { exact: true }).waitFor();
        await page.getByRole("button", { name: "關閉", exact: true }).first().click();
        await page.getByText("承諾詳情", { exact: true }).waitFor({ state: "hidden" });
        await page.getByText("Fixture sponsor A", { exact: true }).waitFor();
        expect(writes).toBe(0);
        await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
        await page.getByText("Fixture sponsor B", { exact: true }).waitFor();
        await page.getByRole("button", { name: "暫時跳過", exact: true }).click();
        await page
          .getByText("本頁憑證已全部跳過，請查看下一頁或重新開始。", { exact: true })
          .waitFor();
        expect(writes).toBe(0);
      },
      TEST_TIMEOUT,
    );
  }

  test(
    "Sprint 6A admin uses content chips, pins a view, and opens it from Quick Jump",
    async () => {
      const draftId = crypto.randomUUID();
      const stamp = "2026-12-18T02:00:00Z";
      await page.route("**/api/admin/content?*", (route) =>
        route.fulfill({
          json: {
            items: [
              {
                id: draftId,
                slug: "s6a-draft",
                title: "Fixture draft",
                subtitle: null,
                summary: "Draft summary",
                coverMediaId: null,
                coverImageUrl: null,
                status: "draft",
                type: "event",
                publishedAt: null,
                ctaLabel: null,
                ctaUrl: null,
                storyProfile: null,
                latestPublicUpdate: null,
                createdAt: stamp,
                updatedAt: stamp,
              },
            ],
            total: 1,
            summary: { published: 0, drafts: 1, rescueStories: 0 },
          },
        }),
      );
      await mockTaskOverview();
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content?status=draft`);
      await page.locator('select[aria-label="狀態"]').waitFor();
      const chips = page.getByRole("group", { name: "已套用的篩選", exact: true });
      await chips.waitFor();
      const statusChip = chips.getByRole("button", {
        name: "移除篩選：狀態：草稿",
        exact: true,
      });
      await statusChip.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => {
        const status = new URL(location.href).searchParams.get("status");
        return status === null || status === "all";
      });
      await page.goto(`${APP}/admin/content?status=draft`);
      await page.getByRole("button", { name: "釘選此檢視", exact: true }).click();
      await page.getByText("已釘選至待辦總覽及快速前往。", { exact: true }).waitFor();
      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("heading", { name: "已釘選檢視", exact: true }).waitFor();
      const pinned = page.getByRole("link", { name: "宣傳內容篩選", exact: true });
      expect(await pinned.getAttribute("href")).toBe("/admin/content?status=draft");
      await page.keyboard.press("Control+k");
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      expect((await dialog.getByText("已儲存檢視", { exact: true }).count()) > 0).toBe(true);
      await dialog.getByRole("searchbox").fill("宣傳內容篩選");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/content\?status=draft$/);
      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("button", { name: "取消釘選：宣傳內容篩選", exact: true }).click();
      await page
        .getByRole("heading", { name: "已釘選檢視", exact: true })
        .waitFor({ state: "hidden" });
    },
    TEST_TIMEOUT,
  );

  test(
    "Sprint 6A staff removes animal filter chips and sees the denied sponsor-proof focus",
    async () => {
      await mockAnimalList();
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin?section=cat&status=available&missingPhoto=true&combined=true`);
      const chips = page.getByRole("group", { name: "已套用的篩選", exact: true });
      await chips.waitFor();
      await chips
        .getByRole("button", { name: "移除篩選：狀態：可領養", exact: true })
        .press("Enter");
      await page.waitForFunction(() => {
        const status = new URL(location.href).searchParams.get("status");
        return status === null || status === "all";
      });
      await chips.getByRole("button", { name: "移除篩選：待補相片", exact: true }).waitFor();
      await page.getByRole("button", { name: "清除全部篩選", exact: true }).click();
      await page.waitForFunction(() => {
        const params = new URL(location.href).searchParams;
        return params.get("missingPhoto") !== "true" && params.get("combined") !== "true";
      });
      await page.goto(`${APP}/admin/sponsorships?proof=pending&backlog=proof`);
      await page
        .getByRole("alert")
        .filter({ hasText: "只有管理員或財務人員可以核實助養憑證。" })
        .waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    "Sprint 6A treasurer removes payment chips and uses the records view safely",
    async () => {
      await mockPayments();
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(
        `${APP}/admin/payments?view=records&pstatus=pending&pprovider=fps&pfrom=2026-12-01`,
      );
      const chips = page.getByRole("group", { name: "已套用的篩選", exact: true });
      await chips.waitFor();
      await chips.getByRole("button", { name: "移除篩選：收款方式：FPS", exact: true }).focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !new URL(location.href).searchParams.has("pprovider"));
      await chips
        .getByRole("button", { name: "移除篩選：收款狀態：待確認", exact: true })
        .waitFor();
      await page.getByRole("button", { name: "清除全部篩選", exact: true }).click();
      await page.waitForFunction(
        () =>
          !new URL(location.href).searchParams.has("pstatus") &&
          !new URL(location.href).searchParams.has("pfrom"),
      );
      expect(new URL(page.url()).searchParams.get("view")).toBe("records");
    },
    TEST_TIMEOUT,
  );

  test(
    "Sprint 6A dashboard shows queue previews and keeps a hidden queue focus link",
    async () => {
      const draftId = crypto.randomUUID();
      const stamp = "2026-12-18T02:00:00Z";
      const cards = [
        {
          key: "content_drafts",
          label: "待審內容草稿",
          guidance: "Check drafts.",
          href: "/admin/content?status=draft",
          metric: { state: "ready", count: 2, oldestAt: stamp },
          previews: [
            {
              id: draftId,
              title: "Preview draft",
              subtitle: "draft",
              at: stamp,
              caseId: null,
              amountCents: null,
              provider: null,
              kind: null,
            },
          ],
        },
        {
          key: "adoption_unassigned",
          label: "待分派領養個案",
          guidance: "Check cases.",
          href: "/admin/applications?owner=unassigned&backlog=case",
          metric: { state: "ready", count: 3, oldestAt: stamp },
          previews: [],
        },
      ];
      await mockTaskOverview(cards, "admin", {
        ...emptyPersonal("admin"),
        waitingOnMe: {
          state: "ready",
          count: 1,
          items: [
            {
              kind: "adoption_assignment",
              id: crypto.randomUUID(),
              label: "Fixture applicant",
              at: stamp,
              amountCents: null,
              provider: null,
            },
          ],
        },
      });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("link", { name: "Preview draft" }).waitFor();
      expect(
        await page.getByRole("link", { name: "Preview draft" }).getAttribute("href"),
      ).toContain(`/admin/content/${draftId}?status=draft`);
      await page.getByRole("link", { name: "立即處理 · 待分派領養個案", exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );
});

describe("sprint 7 today and universal views", () => {
  const personal = (role: "admin" | "staff" | "treasurer", waiting = false) => ({
    role,
    myCases: { state: "ready", count: 0, items: [] },
    myFollowups: { state: "ready", count: 0, items: [] },
    urgentFollowups: { state: "ready", count: 0, items: [] },
    waitingOnMe: waiting
      ? {
          state: "ready",
          count: 1,
          items: [
            {
              kind: "adoption_assignment",
              id: crypto.randomUUID(),
              label: "Fixture applicant",
              at: "2026-12-17T08:00:00Z",
              amountCents: null,
              provider: null,
            },
          ],
        }
      : { state: "ready", count: 0, items: [] },
    activityTrail: { state: "ready", count: 0, items: [] },
    completedToday: { state: "ready", total: 0, categories: [] },
  });
  const contentItem = (status: "draft" | "published") => ({
    id: crypto.randomUUID(),
    slug: `s7-${status}`,
    title: `Sprint 7 ${status} story`,
    subtitle: null,
    summary: "Fixture content",
    coverMediaId: null,
    coverImageUrl: null,
    status,
    type: "event",
    publishedAt: status === "published" ? "2026-12-18T02:00:00Z" : null,
    ctaLabel: null,
    ctaUrl: null,
    storyProfile: null,
    latestPublicUpdate: null,
    createdAt: "2026-12-18T02:00:00Z",
    updatedAt: "2026-12-18T02:00:00Z",
  });

  test(
    "Sprint 7 admin uses one Today view and manages, reorders and opens multiple pinned views",
    async () => {
      await page.route("**/api/admin/content?*", async (route) => {
        const status =
          new URL(route.request().url()).searchParams.get("status") === "published"
            ? "published"
            : "draft";
        const item = contentItem(status);
        await route.fulfill({
          json: {
            items: [item],
            total: 1,
            summary: {
              published: status === "published" ? 1 : 0,
              drafts: status === "draft" ? 1 : 0,
              rescueStories: 0,
            },
          },
        });
      });
      await page.route("**/api/admin/task-overview", (route) =>
        route.fulfill({
          json: {
            personal: personal("admin", true),
            cards: [
              {
                key: "content_drafts",
                label: "待審內容草稿",
                guidance: "Check drafts.",
                href: "/admin/content?status=draft",
                metric: { state: "ready", count: 4, oldestAt: "2026-12-17T08:00:00Z" },
                previews: [
                  {
                    id: crypto.randomUUID(),
                    title: "Preview one",
                    subtitle: "draft",
                    at: "2026-12-17T08:00:00Z",
                    caseId: null,
                    amountCents: null,
                    provider: null,
                    kind: null,
                  },
                  {
                    id: crypto.randomUUID(),
                    title: "Preview two",
                    subtitle: "draft",
                    at: "2026-12-17T08:00:00Z",
                    caseId: null,
                    amountCents: null,
                    provider: null,
                    kind: null,
                  },
                  {
                    id: crypto.randomUUID(),
                    title: "Preview three",
                    subtitle: "draft",
                    at: "2026-12-17T08:00:00Z",
                    caseId: null,
                    amountCents: null,
                    provider: null,
                    kind: null,
                  },
                ],
              },
            ],
          },
        }),
      );

      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "下一步", exact: true }).waitFor();
      await page.getByRole("link", { name: "開始處理", exact: true }).first().waitFor();
      await page.getByText("Preview one", { exact: true }).waitFor();
      await page.getByText("Preview two", { exact: true }).waitFor();
      expect(await page.getByText("Preview three", { exact: true }).count()).toBe(0);

      await page.goto(`${APP}/admin/content?status=draft`);
      const pinDraft = page.getByRole("button", { name: "釘選此檢視", exact: true });
      await pinDraft.waitFor();
      await pinDraft.click();
      await page.getByText("已釘選至待辦總覽及快速前往。", { exact: true }).waitFor();
      await page.goto(`${APP}/admin/content?status=published`);
      const pinPublished = page.getByRole("button", { name: "釘選此檢視", exact: true });
      await pinPublished.waitFor();
      await pinPublished.click();
      await page.getByText("已釘選至待辦總覽及快速前往。", { exact: true }).waitFor();

      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("heading", { name: "已釘選檢視", exact: true }).waitFor();
      expect(await page.getByRole("link", { name: "宣傳內容篩選", exact: true }).count()).toBe(2);

      await page.keyboard.press("Control+k");
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await dialog.getByRole("button", { name: "管理釘選檢視", exact: true }).click();
      await dialog.getByRole("heading", { name: "管理釘選檢視", exact: true }).waitFor();
      const names = dialog.getByRole("textbox", { name: /重新命名檢視/ });
      expect(await names.count()).toBe(2);
      await names.first().fill("Published queue");
      await names.first().press("Enter");
      await dialog.getByText("已更新檢視名稱。", { exact: true }).waitFor();
      await dialog.getByRole("button", { name: "上移檢視：宣傳內容篩選", exact: true }).click();
      await dialog.getByText("已調整檢視次序。", { exact: true }).waitFor();
      await dialog
        .getByRole("button", { name: "設為預設檢視：Published queue", exact: true })
        .click();
      await dialog.getByText("已更新預設檢視。", { exact: true }).waitFor();
      await dialog.getByRole("button", { name: "取消釘選：宣傳內容篩選", exact: true }).click();
      await dialog.getByText("已取消釘選。", { exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.closest('[role="dialog"]') !== null);
      await page.keyboard.press("Escape");
      await dialog.getByRole("searchbox").waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute("type") === "search");
      expect(
        await dialog
          .getByRole("link", { name: "Published queue", exact: true })
          .getAttribute("href"),
      ).toBe("/admin/content?status=published");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });

      await page.keyboard.press("Control+k");
      await dialog.waitFor();
      await dialog.getByRole("searchbox").fill("Published queue");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/content\?status=published$/);
      await page.locator('select[aria-label="狀態"]').waitFor();

      await page.goto(`${APP}/admin/content?status=draft`);
      const useDefault = page.getByRole("button", { name: "套用預設檢視", exact: true });
      await useDefault.waitFor();
      await useDefault.click();
      await page.waitForFunction(
        () => new URL(location.href).searchParams.get("status") === "published",
      );
      await page.getByText("已套用預設檢視。", { exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    "Sprint 7 admin pins allow-listed views from coordinator, supporter and content review screens",
    async () => {
      await page.route("**/api/admin/task-overview", (route) =>
        route.fulfill({ json: { personal: personal("admin"), cards: [] } }),
      );
      await page.route("**/api/admin/adoptions/animals/pipeline?*", (route) =>
        route.fulfill({ json: { animals: [], total: 0, page: 1, pageSize: 50 } }),
      );
      await page.route("**/api/admin/adoptions/reference-data", (route) =>
        route.fulfill({
          json: {
            positions: { ok: true, data: [] },
            arrivalSources: { ok: true, data: [] },
            statuses: { ok: true, data: [] },
          },
        }),
      );
      await page.route("**/api/admin/adoptions/tasks?*", (route) =>
        route.fulfill({ json: { tasks: [], total: 0 } }),
      );
      await page.route("**/api/admin/adoptions/statuses", (route) =>
        route.fulfill({ json: { statuses: [] } }),
      );
      await page.route("**/api/admin/supporters?*", (route) =>
        route.fulfill({ json: { supporters: [], total: 0 } }),
      );
      await page.route("**/api/admin/content?*", (route) =>
        route.fulfill({
          json: {
            items: [],
            total: 0,
            summary: { published: 0, drafts: 0, rescueStories: 0 },
          },
        }),
      );
      await page.route("**/api/admin/content-review?*", (route) =>
        route.fulfill({ json: { items: [], total: 0 } }),
      );

      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      const dialog = page.getByRole("dialog");

      async function pinAndCheck(
        path: string,
        heading: string,
        linkName: string,
        expectedHref: string,
        reviewQueue = false,
      ) {
        await page.goto(`${APP}${path}`);
        await page.getByRole("heading", { name: heading, exact: true }).waitFor();
        const controls = reviewQueue
          ? page.locator("details[open]").getByRole("group", { name: "已儲存篩選", exact: true })
          : page.getByRole("group", { name: "已儲存篩選", exact: true });
        await controls.waitFor();
        await controls.getByRole("button", { name: "釘選此檢視", exact: true }).click();
        await page.getByText("已釘選至待辦總覽及快速前往。", { exact: true }).waitFor();
        await page.keyboard.press("Control+k");
        await dialog.waitFor();
        const link = dialog.getByRole("link", { name: linkName, exact: true });
        await link.waitFor();
        expect(await link.getAttribute("href")).toBe(expectedHref);
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }

      await pinAndCheck(
        "/admin/coordinator/animals?type=cat&positionId=none&groupBy=position&pageSize=50",
        "動物流程",
        "協調員動物流程篩選",
        "/admin/coordinator/animals?type=cat&positionId=none&groupBy=position&pageSize=50",
      );
      await pinAndCheck(
        "/admin/coordinator/tasks?due=overdue&priority=high&openOnly=false",
        "協調員工作中心",
        "協調員工作篩選",
        "/admin/coordinator/tasks?due=overdue&priority=high&openOnly=false",
      );
      await pinAndCheck(
        "/admin/supporters?role=donor",
        "支持者",
        "支持者篩選",
        "/admin/supporters?role=donor",
      );
      await page.goto(`${APP}/admin/content?review_kind=animal&review_quality=all`);
      const reviewDetails = page.locator("details[open]").filter({ hasText: "資料類型" });
      await reviewDetails.waitFor();
      const reviewControls = reviewDetails.getByRole("group", { name: "已儲存篩選", exact: true });
      await reviewControls.waitFor();
      await reviewControls.getByRole("button", { name: "釘選此檢視", exact: true }).click();
      await page.getByText("已釘選至待辦總覽及快速前往。", { exact: true }).waitFor();
      await page.keyboard.press("Control+k");
      await dialog.waitFor();
      expect(
        await dialog.getByRole("link", { name: "內容審核隊列", exact: true }).getAttribute("href"),
      ).toBe("/admin/content?review_kind=animal&review_quality=all");
    },
    TEST_TIMEOUT,
  );

  for (const role of ["staff", "treasurer"] as const) {
    test(
      `Sprint 7 ${role} gets a role-safe Today view and can pin an allowed list view`,
      async () => {
        if (role === "staff") await page.setViewportSize({ width: 390, height: 844 });
        await page.route("**/api/admin/task-overview", (route) =>
          route.fulfill({
            json: {
              personal: personal(role),
              cards: [
                role === "treasurer"
                  ? {
                      key: "payment_pending",
                      label: "待對帳款項",
                      guidance: "Check payments.",
                      href: "/admin?section=payments",
                      metric: { state: "ready", count: 1, oldestAt: null },
                    }
                  : {
                      key: "animal_missing_photo",
                      label: "待補相片動物",
                      guidance: "Check photos.",
                      href: "/admin?section=cat&missingPhoto=true",
                      metric: { state: "ready", count: 1, oldestAt: null },
                    },
              ],
            },
          }),
        );
        await page.route("**/api/admin/adoptions/adopters?*", (route) =>
          route.fulfill({ json: { adopters: [], total: 0 } }),
        );
        await page.route("**/api/admin/sponsorships/pledges?*", (route) =>
          route.fulfill({ json: { pledges: [], total: 0 } }),
        );

        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.getByRole("heading", { name: "下一步", exact: true }).waitFor();
        await page.getByRole("heading", { name: "優先工作", exact: true }).waitFor();
        if (role === "staff") {
          const widths = await page.evaluate(() => ({
            scroll: document.documentElement.scrollWidth,
            inner: window.innerWidth,
          }));
          expect(widths.scroll <= widths.inner + 1).toBe(true);
        }
        await page.keyboard.press("Control+k");
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        await dialog.getByRole("searchbox").waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });

        if (role === "staff") {
          await page.goto(`${APP}/admin/coordinator/adopters?hasOpenCases=true&pageSize=50`);
          await page.getByRole("heading", { name: "領養人", exact: true }).waitFor();
          await page.getByRole("button", { name: "釘選此檢視", exact: true }).click();
          await page.getByText("已釘選至待辦總覽及快速前往。", { exact: true }).waitFor();
          await page.keyboard.press("Control+k");
          await dialog.waitFor();
          const link = dialog.getByRole("link", { name: "領養人篩選", exact: true });
          await link.waitFor();
          expect(await link.getAttribute("href")).toBe(
            "/admin/coordinator/adopters?hasOpenCases=true&pageSize=50",
          );
          await page.keyboard.press("Escape");
        } else {
          await page.goto(
            `${APP}/admin/sponsorships?status=needs_followup&proof=pending&pageSize=50`,
          );
          await page.getByRole("button", { name: "釘選此檢視", exact: true }).waitFor();
          await page.getByRole("button", { name: "釘選此檢視", exact: true }).click();
          await page.getByText("已釘選至待辦總覽及快速前往。", { exact: true }).waitFor();
          await page.keyboard.press("Control+k");
          await dialog.waitFor();
          const link = dialog.getByRole("link", { name: "助養承諾篩選", exact: true });
          await link.waitFor();
          expect(await link.getAttribute("href")).toBe(
            "/admin/sponsorships?status=needs_followup&proof=pending&pageSize=50",
          );
          await page.keyboard.press("Escape");
        }
      },
      TEST_TIMEOUT,
    );
  }
});

describe("sprint 12 action-first setup and plain-language quick nav", () => {
  const adminChecks = [
    {
      id: "followup_overdue",
      section: "adoptions",
      state: "attention",
      href: "/admin/coordinator/tasks?due=overdue",
      value: 2,
    },
    {
      id: "content_expired",
      section: "content",
      state: "unavailable",
      href: "/admin/content?quality=expired",
    },
    {
      id: "volunteer_generation",
      section: "volunteers",
      state: "info",
      href: "/admin/volunteers/settings",
      value: 0,
    },
    {
      id: "payment_methods",
      section: "payments",
      state: "ok",
      href: "/admin/payment-methods",
    },
    {
      id: "animal_missing_photo",
      section: "daily",
      state: "ok",
      href: "/admin?section=cat&missingPhoto=true",
      value: 0,
    },
    {
      id: "adoption_statuses",
      section: "adoptions",
      state: "ok",
      href: "/admin/coordinator/statuses",
    },
  ];
  const staffChecks = [
    {
      id: "followup_overdue",
      section: "adoptions",
      state: "attention",
      href: "/admin/coordinator/tasks?due=overdue",
      value: 2,
    },
    {
      id: "payment_methods",
      section: "payments",
      state: "ok",
      href: "/admin/payment-methods",
    },
    {
      id: "volunteer_job",
      section: "volunteers",
      state: "ok",
      href: "/admin/volunteers",
    },
  ];
  const treasurerChecks = [
    {
      id: "payment_pending",
      section: "payments",
      state: "attention",
      href: "/admin?section=payments#manual-confirmations",
      value: 2,
    },
    {
      id: "payment_methods",
      section: "payments",
      state: "ok",
      href: "/admin/payment-methods",
    },
  ];

  const setupHistoryResponse = {
    checkedAt: "2026-12-20T12:00:00.000Z",
    complete: true,
    unavailableSources: [],
    items: [
      {
        id: "payment:p1",
        source: "payment_methods",
        action: "payment_method.updated",
        actorEmail: "admin@example.test",
        target: { kind: "payment_method", method: "fps", reference: "AAAAAA" },
        timestamp: "2026-12-20T05:00:00.000Z",
      },
      {
        id: "payment:p2",
        source: "payment_methods",
        action: "payment_method.submitted",
        actorEmail: "admin@example.test",
        target: { kind: "payment_method", method: "payme", reference: "BBBBBB" },
        timestamp: "2026-12-20T04:00:00.000Z",
      },
      {
        id: "status:s1",
        source: "adoption_statuses",
        action: "adoption_status.created",
        actorEmail: "admin@example.test",
        target: {
          kind: "adoption_status",
          labelZh: "待聯絡",
          labelEn: "To contact",
          reference: "CCCCCC",
        },
        timestamp: "2026-12-20T03:00:00.000Z",
      },
      {
        id: "access:a1",
        source: "access",
        action: "access.role_changed",
        actorEmail: "admin@example.test",
        target: { kind: "access_account", role: "staff", reference: "DDDDDD" },
        timestamp: "2026-12-20T02:00:00.000Z",
      },
      {
        id: "policy:v1",
        source: "volunteer_policy",
        action: "volunteer_policy.version_saved",
        actorEmail: "admin@example.test",
        target: { kind: "volunteer_policy", reference: "EEEEEE" },
        timestamp: "2026-12-20T01:00:00.000Z",
      },
    ],
  };

  function checksFor(role: "admin" | "staff" | "treasurer") {
    if (role === "admin") return adminChecks;
    if (role === "staff") return staffChecks;
    return treasurerChecks;
  }

  function onboardingFor(role: "admin" | "staff" | "treasurer") {
    return role === "admin"
      ? {
          role,
          isNewAccount: false,
          started: true,
          completedStepIds: ["quick_nav", "setup_health"],
          dismissed: false,
          allCompleted: false,
        }
      : {
          role,
          isNewAccount: false,
          started: false,
          completedStepIds: [],
          dismissed: false,
          allCompleted: false,
        };
  }

  async function configureSetupPreview(role: "admin" | "staff" | "treasurer") {
    await page.route("**/api/admin/setup-health", (route) =>
      route.fulfill({
        json: { checks: checksFor(role), checkedAt: "2026-12-20T12:00:00.000Z" },
      }),
    );
    await page.route("**/api/admin/setup-history", (route) =>
      route.fulfill({ json: setupHistoryResponse }),
    );
    await page.route("**/api/admin/onboarding", (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({ json: onboardingFor(role) });
      }
      return route.fulfill({
        status: 500,
        json: { error: "Preview test does not expect an onboarding mutation" },
      });
    });
  }

  test(
    "admin sees attention-first Setup, searchable settings, compact history and Chinese task aliases",
    async () => {
      await configureSetupPreview("admin");
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "zh"));
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/setup`);
      await page.getByRole("heading", { level: 1, name: "設定與檢查" }).waitFor();
      await page.getByRole("heading", { name: "需要處理", exact: true }).waitFor();
      await page.getByText("最近設定變更", { exact: true }).waitFor();
      const attentionCard = page.locator("article").filter({ hasText: "逾期待跟進" });
      await attentionCard.waitFor();
      const attentionText = await attentionCard.innerText();
      expect(attentionText).toContain("建議負責");
      expect(attentionText).toContain("職員或管理員");
      expect(attentionText).toContain("開啟");
      const unavailableCard = page.locator("article").filter({ hasText: "已過期內容" });
      await unavailableCard.waitFor();
      expect(await unavailableCard.innerText()).toContain("暫時未能讀取");

      const body = await page.locator("body").innerText();
      expect(body.indexOf("需要處理") < body.indexOf("檢查摘要")).toBe(true);
      expect(await page.getByText("公開付款方式", { exact: true }).isVisible()).toBe(false);
      await page
        .locator("summary")
        .filter({ hasText: /項檢查正常/ })
        .click();
      await page.getByText("公開付款方式", { exact: true }).waitFor();

      expect(await page.getByRole("link", { name: /付款方式設定/ }).isVisible()).toBe(false);
      await page
        .locator("summary")
        .filter({ hasText: /所有設定/ })
        .click();
      await page.getByLabel("搜尋設定", { exact: true }).fill("付款方式設定");
      await page.getByText("顯示 1 個設定", { exact: true }).waitFor();
      await page.getByRole("link", { name: /付款方式設定/ }).waitFor();

      const recoveryCard = page.locator("section").filter({
        has: page.getByRole("heading", { name: "開始使用指南", exact: true }),
      });
      await recoveryCard.getByText("已完成 2 / 7 步", { exact: true }).waitFor();
      const nextStepLink = recoveryCard.getByRole("link", { name: "開啟", exact: true });
      await nextStepLink.waitFor();
      expect(await nextStepLink.getAttribute("href")).toBe("/admin/payment-methods");

      expect(await page.getByText("儲存義工政策版本", { exact: true }).isVisible()).toBe(false);
      await page
        .locator("summary")
        .filter({ hasText: /顯示全部 5 項/ })
        .click();
      await page.getByText("儲存義工政策版本", { exact: true }).waitFor();
      await page.getByLabel("按來源篩選", { exact: true }).selectOption("access");
      await page.getByText("更改角色", { exact: true }).waitFor();
      expect(await page.getByText("更新付款方式", { exact: true }).count()).toBe(0);

      expect(consoleErrors).toEqual([]);
      await page.keyboard.press("Control+K");
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      for (const heading of ["立即處理", "待審閱", "設定"]) {
        await dialog.getByText(heading, { exact: true }).waitFor();
      }
      await dialog.getByRole("searchbox").fill("過期內容");
      await dialog.getByRole("link", { name: "已過期內容", exact: true }).waitFor();
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/content\?quality=expired/);
      const destination = new URL(page.url());
      expect(destination.searchParams.get("quality")).toBe("expired");
      expect(destination.searchParams.get("backlog")).toBe("content");
    },
    TEST_TIMEOUT,
  );

  test(
    "staff sees role-scoped Setup and uses English QuickNav aliases on a narrow viewport",
    async () => {
      await configureSetupPreview("staff");
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/setup`);
      await page.getByRole("heading", { level: 1, name: "Setup and checks" }).waitFor();
      await page.getByRole("heading", { name: "Needs attention", exact: true }).waitFor();
      const attentionCard = page.locator("article").filter({ hasText: "Overdue follow-ups" });
      await attentionCard.waitFor();
      expect(await attentionCard.innerText()).toContain("Staff or admin");
      await page.getByText("Try Quick jump", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Open Quick jump", exact: true }).waitFor();

      const body = await page.locator("body").innerText();
      expect(body.indexOf("Needs attention") < body.indexOf("Check summary")).toBe(true);
      expect(body).not.toContain("Recent setup changes");
      expect(await page.getByText("Public payment methods", { exact: true }).isVisible()).toBe(
        false,
      );
      await page
        .locator("summary")
        .filter({ hasText: /healthy check/ })
        .click();
      await page.getByText("Public payment methods", { exact: true }).waitFor();
      await page.getByText("Volunteer background job", { exact: true }).waitFor();
      await page
        .locator("summary")
        .filter({ hasText: /All settings/ })
        .click();
      await page.getByLabel("Search settings", { exact: true }).fill("faq");
      await page.getByText("1 setting found", { exact: true }).waitFor();
      await page.getByRole("link", { name: /^FAQ/ }).waitFor();
      expect(await page.getByRole("link", { name: /Access management/ }).count()).toBe(0);
      expect(await page.getByRole("link", { name: /Volunteer policy settings/ }).count()).toBe(0);
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
      expect(consoleErrors).toEqual([]);

      const opener = page.getByRole("button", { name: "Quick jump", exact: true }).last();
      await opener.focus();
      await page.keyboard.press("Enter");
      const focusDialog = page.getByRole("dialog");
      await focusDialog.waitFor();
      await page.keyboard.press("Escape");
      await focusDialog.waitFor({ state: "hidden" });
      await page.waitForTimeout(100);
      expect(await opener.evaluate((element) => document.activeElement === element)).toBe(true);

      await page.keyboard.press("Control+K");
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      const dialogBox = await dialog.boundingBox();
      expect(Boolean(dialogBox && dialogBox.width <= 390)).toBe(true);
      await dialog.getByRole("searchbox").fill("volunteer list");
      await dialog
        .getByRole("link", { name: "Volunteer registrations to verify", exact: true })
        .waitFor();
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/volunteers\/tasks\?pending_scope=all/);
      await page.getByRole("button", { name: "Quick jump", exact: true }).first().waitFor();

      await page.keyboard.press("Control+K");
      const secondDialog = page.getByRole("dialog");
      await secondDialog.waitFor();
      await secondDialog.getByRole("searchbox").fill("access roles");
      await secondDialog
        .getByText("No matching tasks, pages, settings or records", { exact: true })
        .waitFor();
      expect(await secondDialog.getByText("Access management", { exact: true }).count()).toBe(0);
      await page.keyboard.press("Escape");
      await secondDialog.waitFor({ state: "hidden" });
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer sees finance-owned Setup actions and jumps to reconciliation by alias",
    async () => {
      await configureSetupPreview("treasurer");
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/setup`);
      await page.getByRole("heading", { level: 1, name: "Setup and checks" }).waitFor();
      await page.getByRole("heading", { name: "Needs attention", exact: true }).waitFor();
      const attentionCard = page.locator("article").filter({ hasText: "Payments to reconcile" });
      await attentionCard.waitFor();
      expect(await attentionCard.innerText()).toContain("Treasurer or admin");
      const body = await page.locator("body").innerText();
      expect(body).not.toContain("Recent setup changes");
      await page
        .locator("summary")
        .filter({ hasText: /healthy check/ })
        .click();
      await page.getByText("Public payment methods", { exact: true }).waitFor();
      await page
        .locator("summary")
        .filter({ hasText: /All settings/ })
        .click();
      await page.getByLabel("Search settings", { exact: true }).fill("payment methods");
      await page.getByText("1 setting found", { exact: true }).waitFor();
      await page.getByRole("link", { name: /Payment method settings/ }).waitFor();
      expect(await page.getByRole("link", { name: /FAQ/ }).count()).toBe(0);
      expect(await page.getByRole("link", { name: /Access management/ }).count()).toBe(0);
      expect(consoleErrors).toEqual([]);

      await page.keyboard.press("Control+K");
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await dialog.getByRole("searchbox").fill("reconcile");
      await dialog.getByRole("link", { name: "Payments to reconcile", exact: true }).waitFor();
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\?section=payments/);
      expect(new URL(page.url()).hash).toBe("#manual-confirmations");
      await page.getByRole("button", { name: "Quick jump", exact: true }).first().waitFor();

      await page.keyboard.press("Control+K");
      const secondDialog = page.getByRole("dialog");
      await secondDialog.waitFor();
      await secondDialog.getByRole("searchbox").fill("unassigned cases");
      await secondDialog
        .getByText("No matching tasks, pages, settings or records", { exact: true })
        .waitFor();
      expect(await secondDialog.getByText("Access management", { exact: true }).count()).toBe(0);
      await page.keyboard.press("Escape");
      await secondDialog.waitFor({ state: "hidden" });
    },
    TEST_TIMEOUT,
  );
});

describe("sprint 8a shared bulk workflow", () => {
  const supporter = (id: string, name: string) => ({
    id,
    name,
    email: `${name.toLowerCase().replaceAll(" ", ".")}@example.test`,
    phone: null,
    language: "zh-HK",
    tags: [],
    roles: ["donor"],
    deletedAt: null,
    lastGiftAt: null,
    lastGiftAmountCents: null,
    lifetimeAmountCents: 0,
    donationCount: 0,
    receiptNeeded: false,
    emailConsent: "opt_in",
    whatsappConsent: null,
  });

  test(
    "Sprint 8A admin previews, confirms, and retries a bulk tag without bypassing review",
    async () => {
      const ids = [crypto.randomUUID(), crypto.randomUUID()];
      const operationId = crypto.randomUUID();
      const createdAt = "2026-12-19T02:00:00Z";
      const expiresAt = "2099-12-19T02:15:00Z";
      const filterHash = "a".repeat(64);
      const item = (id: string, status: "pending" | "succeeded") => ({
        entityId: id,
        status,
        reasonCode: null,
        beforeTags: [],
        afterTags: status === "succeeded" ? ["VIP"] : [],
        expectedVersion: 1,
      });
      const operation = (
        state: "pending" | "partial" | "done",
        items: ReturnType<typeof item>[],
      ) => ({
        operationId,
        tag: "VIP",
        filterHash,
        createdAt,
        expiresAt,
        state,
        items,
      });
      let applyCount = 0;
      await page.route("**/api/admin/supporters?*", (route) =>
        route.fulfill({
          json: {
            supporters: [supporter(ids[0], "Fixture One"), supporter(ids[1], "Fixture Two")],
            total: 2,
          },
        }),
      );
      await page.route("**/api/admin/supporters/tag-bulk", async (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({
            json: operation(
              "pending",
              ids.map((id) => item(id, "pending")),
            ),
          });
        }
        const body = (await route.request().postDataJSON()) as {
          action: string;
          ids?: string[];
          tag?: string;
        };
        if (body.action === "preview") {
          expect(body.ids).toEqual(ids);
          expect(body.tag).toBe("VIP");
          return route.fulfill({
            json: operation(
              "pending",
              ids.map((id) => item(id, "pending")),
            ),
          });
        }
        applyCount++;
        if (applyCount === 1) {
          return route.fulfill({
            json: operation("partial", [item(ids[0], "succeeded"), item(ids[1], "pending")]),
          });
        }
        return route.fulfill({
          json: operation("done", [item(ids[0], "succeeded"), item(ids[1], "succeeded")]),
        });
      });

      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/supporters`);
      await page.getByRole("heading", { name: "支持者", exact: true }).waitFor();
      await page.getByRole("group", { name: "支持者批量操作", exact: true }).waitFor();
      await page.getByRole("group", { name: "選擇批量動作", exact: true }).waitFor();
      await page.getByRole("heading", { name: "批量加入支持者標籤", exact: true }).waitFor();

      await page.getByRole("button", { name: "批量指派跟進負責人", exact: true }).click();
      await page.getByRole("heading", { name: "批量指派跟進負責人", exact: true }).waitFor();
      await page
        .getByRole("heading", { name: "批量加入支持者標籤", exact: true })
        .waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "聯絡資料格式整理預覽", exact: true }).click();
      await page.getByRole("heading", { name: "聯絡資料格式整理預覽", exact: true }).waitFor();
      await page.getByRole("button", { name: "批量加入支持者標籤", exact: true }).click();
      await page.getByRole("heading", { name: "批量加入支持者標籤", exact: true }).waitFor();

      await page
        .getByRole("group", { name: "支持者批量操作", exact: true })
        .getByRole("button", { name: "選取本頁", exact: true })
        .click();
      await page.getByText("已選取 2 位支持者", { exact: true }).waitFor();
      await page.getByLabel("批量標籤").fill("VIP");
      await page.getByRole("button", { name: "建立預覽", exact: true }).click();
      await page.getByRole("heading", { name: "標籤：VIP · 2 筆", exact: true }).waitFor();

      const apply = page.getByRole("button", { name: "套用待處理項目", exact: true });
      expect(await apply.isDisabled()).toBe(true);
      await page
        .getByRole("checkbox", {
          name: "確認已核對所選範圍及套用前後差異",
          exact: true,
        })
        .check();
      await apply.click();
      await page.getByRole("button", { name: "重試待處理項目", exact: true }).click();
      await page.getByText("已沒有待處理項目，請核對逐筆結果。", { exact: true }).waitFor();
      expect(applyCount).toBe(2);
    },
    TEST_TIMEOUT,
  );

  test(
    "Sprint 8A treasurer reuses the shared chooser on Supporters",
    async () => {
      const ids = [crypto.randomUUID(), crypto.randomUUID()];
      await page.route("**/api/admin/supporters?*", (route) =>
        route.fulfill({
          json: {
            supporters: [supporter(ids[0], "Fixture One"), supporter(ids[1], "Fixture Two")],
            total: 2,
          },
        }),
      );
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/supporters`);
      await page.getByRole("group", { name: "支持者批量操作", exact: true }).waitFor();
      await page.getByRole("button", { name: "批量指派跟進負責人", exact: true }).click();
      await page.getByRole("heading", { name: "批量指派跟進負責人", exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    "Sprint 8A staff uses the shared pledge selection bar on mobile",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      const pledgeId = crypto.randomUUID();
      await page.route("**/api/admin/sponsorships/pledges?*", (route) =>
        route.fulfill({
          json: {
            pledges: [
              {
                id: pledgeId,
                supporterId: crypto.randomUUID(),
                supporterName: "Fixture sponsor",
                supporterEmail: null,
                monthlyTier: "100",
                amountCents: 10000,
                currency: "HKD",
                language: "zh-HK",
                status: "needs_followup",
                createdAt: "2026-12-18T02:00:00Z",
                updatedAt: "2026-12-18T02:00:00Z",
              },
            ],
            total: 1,
          },
        }),
      );
      await page.route("**/api/admin/sponsorships/followup-assignees", (route) =>
        route.fulfill({
          json: {
            assignees: [
              { authUserId: crypto.randomUUID(), email: "staff@e2e.test", role: "staff" },
            ],
          },
        }),
      );
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/sponsorships?status=needs_followup`);
      await page.getByRole("group", { name: "助養跟進選取", exact: true }).waitFor();
      await page.getByRole("button", { name: "選取本頁待跟進", exact: true }).click();
      await page.getByText("已選取 1 個承諾", { exact: true }).waitFor();
      await page.getByRole("heading", { name: "批量分派助養跟進", exact: true }).waitFor();
      const widths = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(widths.scroll <= widths.inner + 1).toBe(true);
    },
    TEST_TIMEOUT,
  );
});

describe("supporter bulk selection", () => {
  test(
    "changing filters releases a slow select-all and returning keeps only the new selection",
    async () => {
      await signInAsAdminAndOpenDashboard();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let finished!: () => void;
      const settled = new Promise<void>((resolve) => {
        finished = resolve;
      });
      const supporter = (name: string) => ({
        id: name,
        name,
        email: `${name}@example.test`,
        roles: [],
        lifetimeAmountCents: 0,
        lastGiftAmountCents: 0,
      });
      await page.route("**/api/admin/supporters?*", async (route) => {
        const params = new URL(route.request().url()).searchParams;
        const supporters = params.get("q")
          ? [supporter("Other")]
          : [supporter("First"), supporter("Second")];
        const json = { supporters, total: supporters.length };
        if (params.get("pageSize") === "100") {
          await gate;
          try {
            await route.fulfill({ json });
          } finally {
            finished();
          }
        } else await route.fulfill({ json });
      });
      await page.goto(`${APP}/admin/supporters`);
      const started = page.waitForRequest(
        (req) =>
          new URL(req.url()).searchParams.get("pageSize") === "100" &&
          new URL(req.url()).pathname === "/api/admin/supporters",
      );
      await page.getByRole("button", { name: /選取全部符合條件/ }).click();
      await started;
      const search = page.getByRole("textbox", { name: "搜尋支持者" });
      const first = page.getByRole("checkbox", { name: "選取 First", exact: true });
      const second = page.getByRole("checkbox", { name: "選取 Second", exact: true });
      try {
        await search.fill("Other");
        await page.getByRole("checkbox", { name: "選取 Other" }).check();
        await search.fill("");
        await second.check();
      } finally {
        release();
      }
      await settled;
      expect(await first.isChecked()).toBe(false);
      expect(await second.isChecked()).toBe(true);
    },
    TEST_TIMEOUT,
  );
});

describe("daily dashboard and adoption queue", () => {
  for (const role of ["admin", "staff", "treasurer"] as const) {
    test(
      `${role} can follow permitted queues and retain case filters`,
      async () => {
        const english = role !== "admin";
        await page.addInitScript(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          english ? "en" : "zh",
        );
        await page.setViewportSize({ width: english ? 390 : 1280, height: 844 });
        const actor = ACCOUNTS[role]!.id;
        const id = crypto.randomUUID();
        const stage = crypto.randomUUID();
        const stamp = "2026-12-01T08:00:00Z";
        let owner: string | null = null;
        let applied = 0;
        const operationId = crypto.randomUUID();
        const status = {
          id: stage,
          category: "adoption_case",
          key: "pending",
          label_zh: "Pending",
          label_en: "Pending",
          is_active: true,
          is_closing: false,
          is_final: false,
          sort_order: 1,
          color: null,
        };
        const row = {
          id,
          applicant_name: "Fixture applicant",
          applicant_phone: "00000000",
          applicant_email: null,
          animal_type: "cat",
          requested_animal_id: null,
          created_at: stamp,
          closed_at: null,
          status_id: stage,
        };
        const jsonRows = (rows: unknown[]) =>
          Response.json(rows, {
            headers: {
              "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0",
            },
          });
        fake.respond("/rest/v1/rpc/admin_task_overview_v2", async (request) => {
          const args = await request.json();
          expect(args.p_role).toBe(role);
          return Response.json(
            [
              "adoption_unassigned",
              "payment_pending",
              "volunteer_pending",
              "followup_overdue",
              "animal_missing_photo",
              "content_drafts",
              "content_expired",
              "media_failed",
              "delivery_attention",
              "sponsorship_proof_pending",
              "sponsorship_followup",
            ].map((key) => ({
              task_key: key,
              item_count: key === "sponsorship_followup" ? 0 : 1,
              oldest_at: stamp,
              previews: [],
            })),
          );
        });
        fake.respond("/rest/v1/coordinator_status", () => jsonRows([status]));
        fake.respond("/rest/v1/adoption_case", (request) => {
          const params = new URL(request.url).searchParams;
          const assigned = params.get("assigned_to");
          if (assigned && assigned !== "is.null") expect(assigned).toBe(`eq.${actor}`);
          if (params.has("overdue.due_at"))
            expect(params.get("overdue.completed_at")).toBe("is.null");
          return jsonRows(
            assigned && assigned !== (owner ? `eq.${owner}` : "is.null")
              ? []
              : [{ ...row, assigned_to: owner }],
          );
        });
        await page.route(`**/api/admin/adoptions/cases/${id}`, (route) =>
          route.fulfill({
            json: {
              case: {
                id,
                applicantName: row.applicant_name,
                animalType: "cat",
                createdAt: stamp,
                closedAt: null,
                status: {
                  id: stage,
                  category: "adoption_case",
                  key: "pending",
                  labelZh: "Pending",
                  labelEn: "Pending",
                  isActive: true,
                },
                matches: [],
                followups: [],
                assessment: {},
                preferences: {},
                publicAdoption: null,
                successfulAdoption: null,
              },
            },
          }),
        );
        await page.route("**/api/admin/access/users", (route) =>
          route.fulfill({
            json: {
              users: [
                { authUserId: actor, role, status: "active", email: "fixture@example.invalid" },
              ],
            },
          }),
        );
        const receipt = () =>
          Response.json({
            operationId,
            assigneeUserId: actor,
            statusId: stage,
            items: [
              {
                entityId: id,
                status: applied ? "succeeded" : "pending",
                beforeAssignee: null,
                afterAssignee: actor,
              },
            ],
          });
        fake.respond("/rest/v1/rpc/create_adoption_assignment_bulk_preview", async (request) => {
          const args = await request.json();
          expect(args.p_ids).toEqual([id]);
          expect(args.p_assignee).toBe(actor);
          expect(args.p_actor).toBe(actor);
          return receipt();
        });
        fake.respond("/rest/v1/rpc/get_adoption_assignment_bulk_operation", receipt);
        fake.respond("/rest/v1/rpc/apply_adoption_assignment_bulk_item", async (request) => {
          const args = await request.json();
          expect(args.p_case).toBe(id);
          expect(args.p_actor).toBe(actor);
          owner = actor;
          applied++;
          return Response.json({ status: "succeeded" });
        });
        await page.route("**/api/admin/payments?*", (route) =>
          route.fulfill({
            json: {
              payments: [],
              receipts: [],
              total: 0,
              summary: { awaitingReconcile: 0, awaitingReceipt: 0, confirmedAmountCents: 0 },
            },
          }),
        );
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        const adoptionLink = page.locator(
          'article a[href="/admin/applications?owner=unassigned&backlog=case"]',
        );
        const manual = page
          .locator('article a[href$="#manual-confirmations"]')
          .filter({ hasText: english ? "Payments to reconcile" : "待對帳款項" });
        await page.locator("article a").first().waitFor();
        if (role === "treasurer") {
          expect(await adoptionLink.count()).toBe(0);
          await manual.press("Enter");
          await page
            .getByText("No manual payments awaiting confirmation.", { exact: true })
            .waitFor();
          expect(applied).toBe(0);
          return;
        }
        expect(await manual.count()).toBe(role === "admin" ? 1 : 0);
        expect(
          await page.locator('article a[href="/admin/volunteers/tasks?pending_scope=all"]').count(),
        ).toBe(1);
        expect(
          await page
            .locator(
              'article a[href="/admin/volunteers/tasks?pending_scope=all&backlog=volunteer"]',
            )
            .count(),
        ).toBe(1);
        await page.evaluate(() =>
          sessionStorage.setItem("hkscda.admin.list.query.adoption-cases", "Old search"),
        );
        await adoptionLink.first().press("Enter");
        await page.waitForURL((url) => url.searchParams.get("backlog") === "case");
        await page
          .getByRole("heading", {
            name: english ? "Clear unassigned cases" : "清理未分派個案",
            exact: true,
          })
          .waitFor();
        await page.getByRole("heading", { name: "Fixture applicant", exact: true }).waitFor();
        expect(
          await page
            .getByRole("button", {
              name: english ? "Assign case" : "分派個案",
              exact: true,
            })
            .count(),
        ).toBe(role === "admin" ? 1 : 0);
        await page.goto(`${APP}/admin/applications?owner=unassigned`);
        const application = page.getByRole("link", { name: "Fixture applicant", exact: true });
        await application.waitFor();
        expect(new URL(page.url()).searchParams.has("q")).toBe(false);
        expect(
          await page.locator("input[placeholder]").filter({ visible: true }).first().inputValue(),
        ).toBe("");
        const scope = page.getByRole("button", {
          name: english ? "Unassigned" : "未分派",
          exact: true,
        });
        expect(await scope.getAttribute("aria-pressed")).toBe("true");
        await page
          .getByRole("button", { name: english ? "Save filters" : "儲存篩選", exact: true })
          .press("Enter");
        await page
          .getByRole("button", { name: english ? "My cases" : "我的個案", exact: true })
          .press("Enter");
        await application.waitFor({ state: "hidden" });
        await page
          .getByRole("button", {
            name: english ? "Use saved filters" : "套用已儲存篩選",
            exact: true,
          })
          .press("Enter");
        await application.press("Enter");
        await page
          .getByRole("link", { name: english ? "Back to cases" : "返回個案", exact: true })
          .press("Enter");
        await application.waitFor();
        expect(await scope.getAttribute("aria-pressed")).toBe("true");
        const assign = page.getByRole("button", {
          name: english ? "Assign case" : "分派個案",
          exact: true,
        });
        await page.locator('section[aria-busy="false"]').filter({ has: application }).waitFor();
        const overdue = page.getByRole("button", {
          name: english ? "Overdue follow-ups" : "逾期跟進",
          exact: true,
        });
        const updated = page.waitForResponse(
          (response) =>
            response.url().includes("/adoptions/cases?") && response.url().includes("overdue=true"),
        );
        await overdue.press("Enter");
        expect((await updated).ok()).toBe(true);
        await page.locator('section[aria-busy="false"]').filter({ has: application }).waitFor();
        if (role === "admin") {
          await assign.and(page.locator(":enabled")).press("Enter");
          const dialog = page.getByRole("dialog");
          await dialog.getByRole("button", { name: "確認分派", exact: true }).waitFor();
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          expect(applied).toBe(0);
          await assign.and(page.locator(":enabled")).press("Enter");
          await dialog.getByRole("button", { name: "確認分派", exact: true }).click();
          await page.getByText("已分派個案。", { exact: true }).waitFor();
          expect(applied).toBe(1);
          await application.waitFor({ state: "hidden" });
          await page.getByRole("button", { name: "我的個案", exact: true }).press("Enter");
          await application.waitFor();
        } else {
          expect(await assign.count()).toBe(0);
          expect(applied).toBe(0);
        }
      },
      TEST_TIMEOUT,
    );
  }
});

describe("payment exceptions queue", () => {
  for (const role of ["admin", "treasurer", "staff"] as const) {
    test(
      `${role} sees the appropriate payment exception actions`,
      async () => {
        await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
        if (role !== "admin") await page.setViewportSize({ width: 390, height: 850 });
        const fixture = {
          id: "payment-exception-fixture",
          provider: "fps",
          provider_ref: "E2E-FPS-HINT",
          status: "pending",
          amount_cents: 12500,
          bank_reference: null,
          created_at: "2026-12-15T02:00:00Z",
          donation: {
            id: "donation-exception-fixture",
            status: "pending",
            purpose: "general",
            receipt_requested: false,
            supporter: { name: "Fixture payment donor" },
          },
        };
        let credited = false;
        let previewCalls = 0;
        let confirmations = 0;
        await page.route("**/api/admin/payments?*", async (route) => {
          if (new URL(route.request().url()).searchParams.get("exception") === "manual") {
            if (role === "staff") return route.fallback();
            return route.fulfill({
              json: { payments: credited ? [] : [fixture], total: credited ? 0 : 1 },
            });
          }
          return route.fulfill({
            json: {
              payments: [],
              receipts: [],
              total: 0,
              summary: { awaitingReconcile: 0, awaitingReceipt: 0, confirmedAmountCents: 0 },
            },
          });
        });
        await page.route("**/api/admin/finance/bank-statement-preview", async (route) => {
          if (role === "staff") return route.fallback();
          previewCalls++;
          const input = route.request().postDataJSON();
          expect(input.csvText).toContain("UNKNOWN-FIXTURE");
          const row = {
            receivedOn: "2026-12-15",
            amountCents: 12500,
            invalidReason: null,
            paymentHint: null,
          };
          return route.fulfill({
            json: {
              fileSha256: "f".repeat(64),
              generatedAt: "2026-12-15T02:00:00Z",
              summary: {
                total: 2,
                invalid: 0,
                duplicate: 0,
                credited: 0,
                candidates: 1,
                unmatched: 1,
              },
              rows: [
                {
                  ...row,
                  ordinal: 1,
                  bankReference: "UNKNOWN-FIXTURE",
                  referenceKey: "unknown-fixture",
                  status: "unmatched",
                  candidateCount: 0,
                  candidates: [],
                },
                {
                  ...row,
                  ordinal: 2,
                  bankReference: "EXACT-FIXTURE",
                  referenceKey: "exact-fixture",
                  paymentHint: "E2E-FPS-HINT",
                  status: "candidate_exact",
                  candidateCount: 1,
                  candidates: [
                    { id: fixture.id, provider: "fps", providerRef: fixture.provider_ref },
                  ],
                },
              ],
            },
          });
        });
        await page.route(`**/api/admin/payments/${fixture.id}/reconcile`, async (route) => {
          confirmations++;
          expect(route.request().postDataJSON()).toEqual({ bankReference: "FIXTURE-BANK-CREDIT" });
          credited = true;
          return route.fulfill({ json: { kind: "applied", deliveryStatus: "complete" } });
        });
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin?section=payments`);
        const scope = page.getByRole("region", { name: "Payment exceptions", exact: true });
        if (role === "staff") {
          await page
            .getByRole("heading", { name: /^(Payments|Payment records)$/, level: 1 })
            .waitFor();
          expect(await scope.count()).toBe(0);
          const denied = await page.evaluate(async () => {
            const { accessToken } = await fetch("/api/admin/session/bootstrap", {
              method: "POST",
            }).then((response) => response.json());
            return Promise.all([
              fetch("/api/admin/payments?exception=manual", {
                headers: { authorization: `Bearer ${accessToken}` },
              }),
              fetch("/api/admin/finance/bank-statement-preview", {
                method: "POST",
                headers: {
                  authorization: `Bearer ${accessToken}`,
                  "content-type": "application/json",
                },
                body: JSON.stringify({ csvText: "fixture" }),
              }),
            ]).then((responses) => responses.map((response) => response.status));
          });
          expect(denied).toEqual([403, 403]);
          return;
        }
        await scope
          .getByRole("button", { name: "Manual confirmations", exact: true })
          .press("Enter");
        const review = scope.getByRole("button", { name: "Review payment", exact: true });
        await review.press("Enter");
        const dialog = page.getByRole("dialog");
        await dialog.getByText(/Fixture payment donor/).waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        expect(confirmations).toBe(0);
        await review.press("Enter");
        await dialog.getByRole("textbox").fill("FIXTURE-BANK-CREDIT");
        await dialog.getByRole("button", { name: "Confirm payment", exact: true }).press("Enter");
        await scope
          .getByText("No manual payments awaiting confirmation.", { exact: true })
          .waitFor();
        expect(confirmations).toBe(1);

        await scope
          .getByRole("button", { name: "Unmatched transfers", exact: true })
          .press("Enter");
        await scope.locator("#bank-statement-csv").setInputFiles({
          name: "fixture.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(
            "bank_reference,received_on,currency,amount_hkd,payment_hint\nUNKNOWN-FIXTURE,2026-12-15,HKD,125.00,",
          ),
        });
        await scope.getByRole("button", { name: /read-only preview/i }).press("Enter");
        const transfer = scope.getByRole("button", {
          name: "Review transfer details",
          exact: true,
        });
        await transfer.press("Enter");
        await dialog.getByText("No payment candidate", { exact: true }).waitFor();
        expect(await dialog.getByRole("button", { name: /confirm|credit/i }).count()).toBe(0);
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        await scope
          .getByRole("button", { name: "All preview results", exact: true })
          .press("Enter");
        await scope.getByText("EXACT-FIXTURE", { exact: true }).waitFor();
        expect(previewCalls).toBe(1);
      },
      TEST_TIMEOUT,
    );
  }
});

describe("receipt recovery", () => {
  test(
    "retains delivery recovery after the payment row changes and reports receipt failures",
    async () => {
      await signInAsAdminAndOpenDashboard();
      let credited = false;
      let reconcilePosts = 0;
      let deliveryPosts = 0;
      let finishReconciliation!: () => void;
      const release = new Promise<void>((resolve) => {
        finishReconciliation = resolve;
      });
      const receiptNo = "E2E-001";
      await page.route("**/api/admin/payments?*", (route) => {
        const status = credited ? "succeeded" : "pending";
        return route.fulfill({
          json: {
            payments: [
              {
                id: "pay-1",
                provider: "fps",
                status,
                amount_cents: 10000,
                donation: {
                  id: "don-1",
                  status,
                  purpose: "general",
                  receipt_requested: true,
                  supporter: { name: "Fixture Donor", email: "donor@example.org" },
                },
              },
            ],
            receipts: credited
              ? [
                  {
                    id: "receipt-1",
                    receipt_no: receiptNo,
                    donation_ids: ["don-1"],
                    status: "issued",
                    published_at: null,
                  },
                ]
              : [],
            total: 1,
            page: 1,
            pageSize: 25,
            summary: {
              awaitingReconcile: credited ? 0 : 1,
              awaitingReceipt: 0,
              confirmedAmountCents: credited ? 10000 : 0,
            },
          },
        });
      });
      await page.route("**/api/admin/payments/pay-1/reconcile", async (route) => {
        reconcilePosts++;
        await release;
        credited = true;
        await route.fulfill({
          json: { kind: "applied", deliveryJobId: "job-1", deliveryStatus: "retryable" },
        });
      });
      await page.route("**/api/admin/donations/delivery/job-1/retry", (route) => {
        deliveryPosts++;
        return route.fulfill({ json: { deliveryStatus: "complete" } });
      });
      await page.goto(`${APP}/admin?section=payments`);
      await page.getByRole("button", { name: "標記已收款", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("textbox").fill("FIXTURE-FPS");
      const submitted = page.waitForRequest((req) => req.url().endsWith("/pay-1/reconcile"));
      await dialog.getByRole("button", { name: "確認收款" }).click();
      await submitted;
      try {
        await page.keyboard.press("Escape");
        expect(await dialog.isVisible()).toBe(true);
        await dialog.getByRole("button", { name: "取消" }).and(page.locator(":disabled")).waitFor();
      } finally {
        finishReconciliation();
      }
      await dialog.getByRole("alert").filter({ hasText: "收款及稽核已記錄" }).waitFor();
      // The refreshed row has lost the reconcile button while its recovery dialog stays mounted.
      await page.getByText("核對後發布", { exact: true }).first().waitFor({ state: "attached" });
      expect(await dialog.getByRole("button", { name: "確認收款" }).isDisabled()).toBe(true);
      await dialog.getByRole("button", { name: "重試收條及電郵" }).click();
      await dialog.waitFor({ state: "hidden" });
      expect([reconcilePosts, deliveryPosts]).toEqual([1, 1]);

      await page.route("**/api/admin/receipts/receipt-1/publish", (route) =>
        route.fulfill({ status: 503, json: { error: "unavailable" } }),
      );
      await page.getByRole("button", { name: "核對後發布" }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: `未能確認收條 ${receiptNo}` })
        .waitFor();
      await page.route("**/api/admin/receipts/receipt-1/download", (route) =>
        route.fulfill({ status: 503, json: { error: "unavailable" } }),
      );
      const overflow = page.locator("details[data-payment-actions]").first();
      await overflow.locator("summary").click();
      expect(await overflow.getAttribute("open")).not.toBeNull();
      await page.keyboard.press("Escape");
      expect(await overflow.getAttribute("open")).toBeNull();
      await overflow.locator("summary").click();
      await page.getByRole("heading", { name: "收款紀錄" }).click();
      expect(await overflow.getAttribute("open")).toBeNull();
      await overflow.locator("summary").click();
      await page.getByRole("button", { name: "下載收據" }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: `${receiptNo} · 無法準備收據下載` })
        .waitFor();
    },
    TEST_TIMEOUT,
  );
});

describe("authentication", () => {
  test(
    "an anonymous visitor to /admin is sent to the login page",
    async () => {
      await page.goto(`${APP}/admin`);
      await page.waitForURL(/\/admin\/login/);
      expect(await page.locator("#admin-login-email").isVisible()).toBe(true);
    },
    TEST_TIMEOUT,
  );

  test(
    "a valid admin signs in and lands on the dashboard",
    async () => {
      await signInAsAdminAndOpenDashboard();
      await page.getByRole("heading", { level: 1, name: "動物管理" }).waitFor();
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a wrong password and an unknown account get the same message and no session",
    async () => {
      await signIn("admin@e2e.test", "wrong-password");
      const wrongPassword = await page.locator("[role=alert]").innerText();
      await signIn("nobody@e2e.test", "wrong-password");
      const unknownUser = await page.locator("[role=alert]").innerText();
      expect(wrongPassword).toBe("電郵或密碼錯誤");
      // Same text for both, so the form does not reveal which emails have accounts.
      expect(unknownUser).toBe(wrongPassword);
      expect(page.url()).toContain("/admin/login");
    },
    TEST_TIMEOUT,
  );

  test(
    "repeated failures hit the auth provider's rate limit and still show a calm error",
    async () => {
      for (let attempt = 0; attempt < 7; attempt++) {
        await signIn("admin@e2e.test", `guess-${attempt}`);
        await page.locator("[role=alert]").waitFor();
      }
      expect(fake.requests.filter((r) => r === "POST /auth/v1/token").length).toBe(7);
      expect(await page.locator("[role=alert]").isVisible()).toBe(true);
      expect(page.url()).toContain("/admin/login");
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "signing out clears the stored session and protects /admin again",
    async () => {
      await signInAsAdminAndOpenDashboard();
      await page.getByRole("button", { name: "登出" }).click();
      await page.waitForURL(/\/admin\/login/);
      // Only a session-revision marker may remain; no stored value may hold a token.
      const stored = await page.evaluate(() =>
        Object.keys(localStorage).filter((key) =>
          /access_token|refresh_token/.test(localStorage.getItem(key) ?? ""),
        ),
      );
      expect(stored).toEqual([]);
      await page.goto(`${APP}/admin`);
      await page.waitForURL(/\/admin\/login/);
    },
    TEST_TIMEOUT,
  );

  test(
    "BUG-31: a revoked or tampered session is sent back to login, not a blank page",
    async () => {
      await signInAsAdminAndOpenDashboard();
      fake.revokeAllTokens();
      await page.evaluate(() => {
        for (const key of Object.keys(localStorage)) {
          if (!key.endsWith("-auth-token")) continue;
          const session = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
          localStorage.setItem(
            key,
            JSON.stringify({ ...session, access_token: "tampered.token.value" }),
          );
        }
      });
      await page.goto(`${APP}/admin`);
      await page.waitForURL(/\/admin\/login/, { timeout: 20_000 });
    },
    TEST_TIMEOUT,
  );
});

describe("authorization", () => {
  test(
    "a signed-in user without an admin role does not reach the dashboard",
    async () => {
      await signIn("member@e2e.test");
      await page.waitForTimeout(2_000);
      expect(page.url()).not.toMatch(/\/admin\?section=/);
      expect(await page.getByRole("heading", { name: "動物管理" }).count()).toBe(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "BUG-57: an account refused by /api/admin/me stays on login with a reason and no session",
    async () => {
      await signIn("member@e2e.test");
      const alert = page.locator("[role=alert]");
      await alert.waitFor();
      expect(await alert.innerText()).toBe(
        "此帳戶沒有管理後台權限，或已被停用。如需協助，請聯絡管理員。",
      );
      expect(page.url()).toContain("/admin/login");
      const storesSession = await page.evaluate(() =>
        Object.keys(localStorage).some((key) =>
          /access_token|refresh_token/.test(localStorage.getItem(key) ?? ""),
        ),
      );
      expect(storesSession).toBe(false);
    },
    TEST_TIMEOUT,
  );

  test(
    "a treasurer opening access management is shown access denied",
    async () => {
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin?section=payments#delivery-jobs`);
      await page.locator("#delivery-jobs").waitFor();
      await page.goto(`${APP}/admin/access`);
      await page.waitForURL(/\/admin\/access-denied/);
    },
    TEST_TIMEOUT,
  );

  test(
    "staff opening the supporter CRM are shown access denied",
    async () => {
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/supporters`);
      await page.waitForURL(/\/admin\/access-denied/);
    },
    TEST_TIMEOUT,
  );
});

describe("lists, locale and injection", () => {
  test(
    "an empty animal list shows the empty state",
    async () => {
      await signInAsAdminAndOpenDashboard();
      await page.getByText("此分類尚未有動物記錄。").first().waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    "the missing-photo filter can be bookmarked, cleared and restored with Back",
    async () => {
      await signInAsAdminAndOpenDashboard();
      const checkbox = page.getByRole("checkbox", { name: "待補相片" });
      await checkbox.check();
      await page.waitForURL((url) => url.searchParams.get("missingPhoto") === "true");
      await page.reload();
      await checkbox.waitFor();
      expect(await checkbox.isChecked()).toBe(true);
      await page.getByRole("button", { name: "清除篩選" }).click();
      await page.waitForURL((url) => !url.searchParams.has("missingPhoto"));
      await page.goBack();
      await page.waitForFunction(
        () =>
          location.search.includes("missingPhoto=true") &&
          document.querySelector("input[type=checkbox]:checked"),
      );
      expect(await checkbox.isChecked()).toBe(true);
    },
    TEST_TIMEOUT,
  );

  test(
    "Traditional Chinese, emoji and an HTML payload in a record render as text",
    async () => {
      const payload = '<img src=x onerror="window.__xss=1">';
      fake.respond("GET /rest/v1/animals", () =>
        Response.json(
          [animalRow({ name: "小白🐾 貓貓" }), animalRow({ name: payload, code: "C-002" })],
          {
            headers: { "content-range": "0-1/2" },
          },
        ),
      );
      await signInAsAdminAndOpenDashboard();
      await page.getByText("小白🐾 貓貓").waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("table").filter({ hasText: "小白🐾 貓貓" }).waitFor({ state: "detached" });
      await page.getByText("小白🐾 貓貓").waitFor();
      await page.getByText(payload).first().waitFor();
      expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("coordinator navigation and search", () => {
  test(
    "the case list uses statuses loaded by the animal pipeline reference bundle",
    async () => {
      await signInAsAdminAndOpenDashboard();
      let referenceReads = 0;
      let statusReads = 0;
      await page.route("**/api/admin/adoptions/reference-data", async (route) => {
        referenceReads++;
        await route.fulfill({
          json: {
            positions: { ok: true, data: [] },
            arrivalSources: { ok: true, data: [] },
            statuses: {
              ok: true,
              data: [
                {
                  id: "00000000-0000-4000-8000-000000000001",
                  key: "fixture",
                  labelZh: "測試狀態",
                  labelEn: "Fixture status",
                  category: "adoption_case",
                  sortOrder: 1,
                  color: "blue",
                  isActive: true,
                  isSystem: false,
                  isClosing: false,
                  isFinal: false,
                },
              ],
            },
          },
        });
      });
      await page.route("**/api/admin/adoptions/statuses", async (route) => {
        statusReads++;
        await route.fulfill({
          json: {
            statuses: [
              {
                id: "00000000-0000-4000-8000-000000000001",
                key: "fixture",
                labelZh: "測試狀態",
                labelEn: "Fixture status",
                category: "adoption_case",
                sortOrder: 1,
                isActive: true,
              },
            ],
          },
        });
      });
      const loaded = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/adoptions/reference-data"),
      );
      await page.goto(`${APP}/admin/coordinator/animals`);
      await (await loaded).finished();
      await page.getByRole("heading", { name: "動物流程" }).waitFor();
      await page.locator('a[href="/admin/applications"]:visible').first().click();
      await page.getByRole("combobox", { name: "按個案狀態篩選" }).click();
      await page.getByRole("option", { name: /測試狀態/ }).waitFor();
      expect(referenceReads).toBe(1);
      expect(statusReads).toBe(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "adopter search waits for the committed text and keeps it in memory",
    async () => {
      await signInAsAdminAndOpenDashboard();
      const searches: string[] = [];
      await page.route("**/api/admin/adoptions/adopters?*", async (route) => {
        searches.push(new URL(route.request().url()).searchParams.get("q") ?? "");
        await route.fulfill({ json: { adopters: [], total: 0 } });
      });
      await page.goto(`${APP}/admin/coordinator/adopters`);
      const input = page.getByRole("textbox", { name: "搜尋領養人" });
      await input.waitFor();
      const start = new Date();
      await page.clock.install({ time: start });
      await page.clock.pauseAt(new Date(start.getTime() + 10_000));
      const typed = page.waitForResponse(
        (response) => new URL(response.url()).searchParams.get("q") === "kitten",
      );
      for (const letter of "kitten") {
        await input.press(letter);
        await page.clock.runFor(30);
      }
      expect(searches.filter(Boolean)).toEqual([]);
      await page.clock.runFor(350);
      await typed;
      await input.dispatchEvent("compositionstart");
      await input.fill("香港");
      await page.clock.runFor(420);
      expect(searches.filter(Boolean)).toEqual(["kitten"]);
      const committed = page.waitForResponse(
        (response) => new URL(response.url()).searchParams.get("q") === "香港",
      );
      await input.dispatchEvent("compositionend");
      await page.clock.resume();
      await committed;
      expect(searches.filter(Boolean)).toEqual(["kitten", "香港"]);
      expect(new URL(page.url()).searchParams.has("q")).toBe(false);
      await page.reload();
      await input.waitFor();
      expect(await input.inputValue()).toBe("");
    },
    TEST_TIMEOUT,
  );
});

describe("errors and loading", () => {
  test(
    "an API failure shows a friendly retry, and retry recovers",
    async () => {
      let fail = true;
      fake.respond("GET /rest/v1/animals", () =>
        fail
          ? Response.json({ message: "boom", code: "XX000" }, { status: 500 })
          : Response.json([], { headers: { "content-range": "*/0" } }),
      );
      await signInAsAdminAndOpenDashboard();
      const retry = page.getByRole("button", { name: "重試" });
      await retry.waitFor();
      // The server's error text must not reach the page.
      expect(await page.getByText("boom").count()).toBe(0);
      fail = false;
      await retry.click();
      await page.getByText("此分類尚未有動物記錄。").first().waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    "payment pagination survives a failed load and resets only for a committed search",
    async () => {
      await signInAsAdminAndOpenDashboard();
      let failPageTwo = true;
      const reads: string[] = [];
      await page.route("**/api/admin/payments?*", async (route) => {
        const params = new URL(route.request().url()).searchParams;
        const currentPage = params.get("page");
        reads.push(`${currentPage}/${params.get("q") ?? ""}`);
        if (currentPage === "2" && failPageTwo) {
          await route.fulfill({ status: 503, json: { error: "unavailable" } });
          return;
        }
        await route.fulfill({
          json: {
            payments: [],
            receipts: [],
            total: 75,
            summary: { awaitingReconcile: 0, awaitingReceipt: 0, confirmedAmountCents: 0 },
          },
        });
      });
      await page.goto(`${APP}/admin?section=payments`);
      await page.getByRole("button", { name: "下一頁收款紀錄" }).click();
      const tableRetry = page
        .getByRole("table")
        .filter({
          has: page.getByRole("columnheader", { name: "狀態／收條", exact: true }),
        })
        .getByRole("button", { name: "重試", exact: true });
      await tableRetry.waitFor();
      failPageTwo = false;
      await tableRetry.click();
      await page.getByText("2 / 3", { exact: true }).waitFor();
      expect(new URL(page.url()).searchParams.get("ppage")).toBe("2");
      reads.length = 0;
      const search = page.getByRole("textbox", { name: "搜尋姓名 / 電郵 / 參考" });
      await search.dispatchEvent("compositionstart");
      await search.fill("香");
      await page.waitForTimeout(400);
      expect(reads).toEqual([]);
      expect(await page.getByRole("button", { name: "匯出 CSV" }).isDisabled()).toBe(true);
      await search.fill("香港");
      await search.dispatchEvent("compositionend");
      await page.getByText("1 / 3", { exact: true }).waitFor();
      expect(new URL(page.url()).searchParams.has("ppage")).toBe(false);
      expect(new URL(page.url()).searchParams.has("q")).toBe(false);
      expect(reads).toEqual(["1/香港"]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a malformed database response becomes a friendly failure, not a crash",
    async () => {
      fake.respond(
        "GET /rest/v1/animals",
        () => new Response("{not json", { headers: { "content-type": "application/json" } }),
      );
      await signInAsAdminAndOpenDashboard();
      await page.getByRole("button", { name: "重試" }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    "a slow response shows a loading state before the data arrives",
    async () => {
      let releaseResponse = () => {};
      const responseGate = new Promise<void>((resolve) => {
        releaseResponse = resolve;
      });
      fake.respond("GET /rest/v1/animals", async () => {
        await responseGate;
        return Response.json([animalRow({ name: "慢慢" })], {
          headers: { "content-range": "0-0/1" },
        });
      });
      try {
        await signInAsAdminAndOpenDashboard();
        expect(await page.getByText("慢慢").count()).toBe(0);
        await page.getByText("載入中...").waitFor();
        // Release only after observing loading: machine speed must not decide
        // whether the response arrives before this assertion.
        releaseResponse();
        await page.getByText("慢慢").first().waitFor();
      } finally {
        releaseResponse();
      }
    },
    TEST_TIMEOUT,
  );

  test(
    "BUG-32: going offline shows a retryable failure, not a misleading empty list",
    async () => {
      await signInAsAdminAndOpenDashboard();
      // Let the first list read and the search-param navigation settle first; going offline
      // mid-navigation stalls the navigation itself rather than the read under test.
      await page.getByText("此分類尚未有動物記錄。").first().waitFor();
      await page.waitForLoadState("networkidle");
      await context.setOffline(true);
      await page.getByRole("link", { name: "狗狗" }).click();
      await page.getByRole("button", { name: "重試" }).waitFor({ timeout: 20_000 });
      await context.setOffline(false);
    },
    TEST_TIMEOUT,
  );
});

describe("animal editor workflows", () => {
  test(
    "creates from each catalogue, keeps the draft URL, and resolves concurrent edits before publication",
    async () => {
      await signInAsAdminAndOpenDashboard();
      await page.setViewportSize({ width: 390, height: 844 });
      const animal = animalRow({});
      let revision = 0;
      let draft: Record<string, unknown> = {};
      let publicationState = "draft";
      const savedIds: string[] = [];
      const restored: string[] = [];
      const sources: { source: string; note: string }[] = [];
      const versions: { id: string; revision: number; created_at: string }[] = [
        { id: "v1", revision: 1, created_at: "2026-10-01T03:00:00+08:00" },
      ];
      await page.route("**/api/admin/animals/publication/", async (route) => {
        const command = route.request().postDataJSON();
        if (command.kind === "read")
          return route.fulfill({
            json: {
              animal: {
                ...animal,
                ...draft,
                id: command.animal_id,
                publication_state: publicationState,
              },
              draft: { body: draft, revision },
              versions,
            },
          });
        if (command.kind === "preview")
          return route.fulfill({
            json: { preview_id: crypto.randomUUID(), revision, body: draft },
          });
        if (command.expected_revision !== revision)
          return route.fulfill({
            status: 409,
            json: { error: { code: "stale_draft", message: "Changed" } },
          });
        if (command.kind === "save") {
          savedIds.push(command.animal_id);
          draft = command.body;
          return route.fulfill({ json: { kind: "saved", revision: ++revision } });
        }
        if (command.kind === "copy") {
          restored.push(command.version_id);
          draft = { ...draft, name: "Restored" };
          return route.fulfill({ json: { revision: ++revision } });
        }
        if (command.kind === "publish_with_review") {
          sources.push({ source: command.source, note: command.note });
          publicationState = "published";
          // The real endpoint always names the version it published.
          const version = {
            id: crypto.randomUUID(),
            revision,
            created_at: new Date().toISOString(),
          };
          versions.push(version);
          return route.fulfill({ json: { kind: "published", version_id: version.id } });
        }
        if (command.kind === "unpublish") {
          publicationState = "unpublished";
          return route.fulfill({
            json: { kind: "visibility", publication_state: publicationState, revision: ++revision },
          });
        }
        throw new Error(`Unexpected editor command ${command.kind}`);
      });
      for (const section of ["cat", "dog", "sponsor"]) {
        await page.goto(`${APP}/admin?section=${section}`);
        await page.locator('a[href*="/admin/animals/new"]').first().click();
        const species = page.locator("#animal-type");
        await species.waitFor();
        expect(await species.inputValue()).toBe(section === "sponsor" ? "" : section);
        expect(await page.locator("#animal-gender").inputValue()).toBe("");
        expect(await page.locator("[name=sponsorship_eligible]").isChecked()).toBe(
          section === "sponsor",
        );
        expect(await page.locator("[name=adoption_eligible]").isChecked()).toBe(
          section !== "sponsor",
        );
      }
      const save = page.getByRole("button", { name: "儲存草稿", exact: true });
      const name = page.locator("input[name=name]");
      for (const element of [save, page.locator("#animal-type")]) {
        const box = await element.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(845);
      }
      expect(await page.locator("[name=name_en]").isVisible()).toBe(false);
      await name.fill("First");
      await page.locator("#animal-type").selectOption("dog");
      await page.locator("#animal-gender").selectOption("male");
      await page.locator("#animal-age").fill("2");
      await save.click();
      await page.waitForURL(/\/admin\/animals\/[\da-f-]+\/edit(?:\?.*)?$/);
      await page.reload();
      await name.waitFor();
      expect(await name.inputValue()).toBe("First");
      draft = { ...draft, description: "Second editor story" };
      revision++;
      await name.fill("Changed");
      await save.click();
      await page.getByRole("alert").filter({ hasText: "合併後" }).waitFor();
      expect(await page.locator("textarea[name=description]").inputValue()).toBe(
        "Second editor story",
      );
      await save.click();
      await page.getByRole("status").filter({ hasText: "草稿已儲存" }).waitFor();
      expect(draft.description).toBe("Second editor story");
      expect(new Set(savedIds).size).toBe(1);
      draft = { ...draft, name: "Their name" };
      revision++;
      await name.fill("My name");
      await save.click();
      await page.getByRole("button", { name: /最新草稿.*Their name/ }).waitFor();
      expect(await save.isDisabled()).toBe(true);
      await page.getByRole("button", { name: /我的修改.*My name/ }).click();
      await save.click();
      const source = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "發布", exact: true }) })
        .locator("select");
      await source.selectOption("other");
      await page.getByLabel("說明", { exact: true }).pressSequentially("abc");
      await previewAndPublish();
      const link = page.getByRole("link", { name: "查看助養頁" });
      await link.waitFor();
      expect(await link.getAttribute("href")).toBe(`/sponsors/${savedIds[0]}`);
      expect(sources).toEqual([{ source: "other", note: "abc" }]);
      await name.fill("Uncommitted");
      await page.locator("summary").filter({ hasText: "更多操作" }).click();
      await page.getByRole("button", { name: "暫停公開", exact: true }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "暫停公開", exact: true })
        .click();
      await page.getByText("已暫停公開。", { exact: true }).waitFor();
      expect(await name.inputValue()).toBe("Uncommitted");
      expect(draft.name).toBe("My name");
      const restore = page.getByRole("button", { name: "還原版本 1 為草稿", exact: true });
      await restore.click();
      const dialog = page.getByRole("alertdialog");
      await dialog.waitFor();
      expect(restored).toEqual([]);
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      expect(await name.inputValue()).toBe("Uncommitted");
      await restore.click();
      await dialog.getByRole("button", { name: "還原版本 1 為草稿", exact: true }).click();
      await page.waitForFunction(
        () => document.querySelector<HTMLInputElement>("[name=name]")?.value === "Restored",
      );
      expect(restored).toEqual(["v1"]);
    },
    TEST_TIMEOUT,
  );
});

const fixturePng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC",
  "base64",
);

describe("animal photo editing", () => {
  test(
    "validates gallery photos before upload and keeps their previews and uploads on retry",
    async () => {
      await signInAsAdminAndOpenDashboard();
      const animal = animalRow({});
      const image = {
        name: "fixture.png",
        mimeType: "image/png",
        buffer: fixturePng,
      };
      const path = `${animal.id}/test/fixture.png`;
      let signed = 0,
        saves = 0;
      const bodies: Record<string, unknown>[] = [];
      await page.route("**/api/admin/animals/publication/", async (route) => {
        const command = route.request().postDataJSON();
        if (command.kind === "read")
          return route.fulfill({ json: { animal, draft: null, versions: [] } });
        bodies.push(command.body);
        saves++;
        return route.fulfill(
          saves === 1
            ? { status: 503, json: { error: "unavailable" } }
            : { json: { kind: "saved", revision: 1 } },
        );
      });
      await page.route("**/api/admin/animals/draft-photo-upload-url", (route) => {
        signed++;
        return route.fulfill({
          json: {
            bucket: "animal-draft-images",
            path,
            token: "fixture",
            signedUrl: "http://example.invalid/fixture",
          },
        });
      });
      await page.route("**/storage/v1/object/upload/sign/**", (route) =>
        route.fulfill({ json: { Key: path } }),
      );
      await page.goto(`${APP}/admin/animals/${animal.id}/edit`);
      const main = page.locator("#animal-photo");
      await main.setInputFiles(image);
      const replacement = page.getByRole("button", { name: "取消更換主相片" });
      await replacement.click();
      expect(await replacement.count()).toBe(0);
      const picker = page.getByLabel("新增相片集相片");
      await picker.setInputFiles([
        { name: "phone.heic", mimeType: "image/heic", buffer: Buffer.from("invalid") },
        image,
      ]);
      await page.getByRole("alert").filter({ hasText: "phone.heic" }).waitFor();
      const thumbnail = page.locator('article img[src^="data:image/png"]');
      await thumbnail.waitFor();
      await page.waitForFunction(
        () => (document.querySelector("article img") as HTMLImageElement)?.naturalWidth === 1,
      );
      const save = page.locator('button[type="submit"]').last();
      await save.click();
      expect(
        await page.getByLabel(/中文替代文字/).evaluate((el) => el === document.activeElement),
      ).toBe(true);
      await page.getByLabel(/中文替代文字/).fill("測試相片");
      await save.click();
      expect(
        await page.getByLabel(/相片來源/).evaluate((el) => el === document.activeElement),
      ).toBe(true);
      expect(signed).toBe(0);
      await page.getByLabel(/相片來源/).fill("Synthetic fixture");
      await save.click();
      await page.getByRole("alert").filter({ hasText: "未能確認相片已儲存" }).waitFor();
      await save.click();
      await page.getByRole("status").filter({ hasText: "草稿已儲存" }).waitFor();
      await thumbnail.waitFor();
      expect(signed).toBe(1);
      expect(saves).toBe(2);
      expect(bodies[1]).toEqual(bodies[0]);
      expect(bodies[1].gallery).toMatchObject([
        { draft_path: path, alt_zh: "測試相片", source: "Synthetic fixture" },
      ]);
    },
    TEST_TIMEOUT,
  );
});

describe("content authoring", () => {
  for (const resource of ["fees", "estates"] as const) {
    test(
      `adoption ${resource} adopt a background refresh and protect subsequent edits`,
      async () => {
        const isFee = resource === "fees";
        const id = crypto.randomUUID();
        let version = 1;
        await page.route("**/api/admin/adoption-information?*", (route) => {
          const requested = new URL(route.request().url()).searchParams.get("resource");
          const row = { id, version, sortOrder: 0, isPublished: false };
          const item = isFee
            ? { ...row, animalType: "dog", itemName: "Adoption fee", priceHkd: `value-${version}` }
            : { ...row, estateName: "Estate", district: `value-${version}`, notes: null };
          const items = requested === resource ? [item] : [];
          return route.fulfill({
            json: { resource: requested, items, total: items.length, page: 1, pageSize: 50 },
          });
        });
        await signInAsAdminAndOpenDashboard();
        await page.goto(`${APP}/admin/content/adoption`);
        await page.getByRole("tab", { name: isFee ? "領養費用" : "可養狗屋苑" }).click();
        const field = page.getByLabel(isFee ? "價格" : "地區", { exact: true }).last();
        const save = page.getByRole("button", { name: isFee ? "儲存" : "編輯", exact: true });
        const rowAction = page.getByRole("button", { name: isFee ? "上移" : "發布", exact: true });
        const refresh = async () => {
          version++;
          await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
        };
        await page.locator('input[value="value-1"]').waitFor();
        await refresh();
        await page.locator('input[value="value-2"]').waitFor();
        expect(await save.isDisabled()).toBe(true);
        expect(await rowAction.isEnabled()).toBe(true);
        await field.fill("local edit");
        await refresh();
        const loadLatest = page.getByRole("button", {
          name: isFee ? "載入最新費用" : "載入最新版本",
        });
        await loadLatest.waitFor();
        expect(await field.inputValue()).toBe("local edit");
        expect(await save.isDisabled()).toBe(true);
        await loadLatest.click();
        await page.locator('input[value="value-3"]').waitFor();
        expect(await rowAction.isEnabled()).toBe(true);
        expect(await save.isDisabled()).toBe(true);
      },
      TEST_TIMEOUT,
    );
  }

  test(
    "keeps a new draft when browser Back is cancelled and leaves when discarded",
    async () => {
      await signInAsAdminAndOpenDashboard();
      await page.goto(`${APP}/admin/content`);
      const create = page.getByRole("link", { name: "新增內容", exact: true });
      await create.click();
      const body = page.getByLabel(/正文/);
      const draft = "Introduction to the adoption day";
      await body.fill(draft);
      await page.goBack();
      const dialog = page.getByRole("alertdialog");
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      expect(await body.inputValue()).toBe(draft);
      await page.goBack();
      await dialog.getByRole("button", { name: "捨棄並離開", exact: true }).click();
      await create.waitFor();
      expect(new URL(page.url()).pathname).toBe("/admin/content");
    },
    TEST_TIMEOUT,
  );

  test(
    "keeps editing the same knowledge article after its first save",
    async () => {
      const postId = crypto.randomUUID();
      const posts = new Map<string, Record<string, unknown>>();
      const writes: Record<string, unknown>[] = [];
      await page.route("**/api/admin/documents?*", (route) =>
        route.fulfill({ json: { items: [], total: 0 } }),
      );
      await page.route("**/api/admin/adoption-guide-releases?*", (route) =>
        route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 50 } }),
      );
      await page.route("**/api/admin/knowledge**", async (route) => {
        if (route.request().method() === "GET") {
          await route.fulfill({
            json: { posts: [...posts.values()], total: posts.size, page: 1, pageSize: 50 },
          });
          return;
        }
        const input: Record<string, unknown> = route.request().postDataJSON();
        writes.push(input);
        const id =
          typeof input.id === "string" ? input.id : posts.size === 0 ? postId : crypto.randomUUID();
        const post = { ...input, id, revision: writes.length };
        posts.set(id, post);
        await route.fulfill({ json: { post } });
      });
      await signInAsAdminAndOpenDashboard();
      await page.goto(`${APP}/admin/content/knowledge`);
      const section = (heading: string) =>
        page
          .locator("section")
          .filter({ has: page.getByRole("heading", { name: heading, exact: true }) })
          .last();
      const create = section("新增知識文章");
      const title = "Article for follow-up";
      await create.getByLabel("Title", { exact: true }).fill(title);
      await create.getByLabel("簡介").fill("First introduction");
      await create.getByRole("textbox", { name: /外部網址/ }).fill("https://example.test/visit");
      await create.getByRole("button", { name: "Save" }).click();
      const article = section(title);
      await article.getByRole("heading", { name: title }).waitFor();
      expect(await create.getByLabel("Title", { exact: true }).inputValue()).toBe("");
      await article.getByLabel("簡介").fill("Corrected introduction");
      const saved = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/admin/knowledge") && response.request().method() === "POST",
      );
      await article.getByRole("button", { name: "Save" }).click();
      await saved;
      expect(writes.map((write) => write.id)).toEqual([undefined, postId]);
      expect(writes[1].expectedRevision).toBe(1);
      expect([...posts.values()].map((post) => post.shortIntro)).toEqual([
        "Corrected introduction",
      ]);
    },
    TEST_TIMEOUT,
  );
});

describe("clear today's backlog", () => {
  for (const role of ["admin", "staff"] as const) {
    test(
      `${role} clears one expired item without changing another`,
      async () => {
        const english = role === "staff";
        await page.setViewportSize({ width: english ? 390 : 1280, height: 850 });
        await page.addInitScript(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          english ? "en" : "zh",
        );
        const first = crypto.randomUUID();
        const second = crypto.randomUUID();
        const items = [
          {
            entity_id: first,
            title: "Older fixture",
            publication_state: "published",
            effective_until: "2026-01-01T00:00:00Z",
          },
          {
            entity_id: second,
            title: "Newer fixture",
            publication_state: "draft",
            effective_until: "2026-02-01T00:00:00Z",
          },
        ];
        fake.respond("/rest/v1/rpc/editorial_quality_queue", () =>
          Response.json({ items, total: items.length }),
        );
        await page.route(`**/api/admin/content/${first}**`, async (route) => {
          if (route.request().method() === "POST") {
            items.shift();
            return route.fulfill({ json: { content: { id: first, status: "archived" } } });
          }
          const current = items[0];
          return route.fulfill({
            json: {
              content: {
                id: current?.entity_id,
                title: current?.title,
                status: current?.publication_state,
                version: 3,
                contentClass: "verified",
                effectiveUntil: current?.effective_until,
                links: [],
                media: [],
                updates: [],
              },
            },
          });
        });
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin/content?quality=expired&backlog=content`);
        await page.getByRole("heading", { name: "Older fixture" }).waitFor();
        await page
          .getByRole("button", { name: english ? "Archive" : "\u5c01\u5b58", exact: true })
          .press("Enter");
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: english ? "Archive" : "\u5c01\u5b58", exact: true })
          .press("Enter");
        await page.getByRole("heading", { name: "Newer fixture" }).waitFor();
        expect(items.map((item) => item.entity_id)).toEqual([second]);
      },
      TEST_TIMEOUT,
    );
  }

  for (const role of ["admin", "staff"] as const) {
    test(
      `${role} can skip or decline a missing photo without publishing`,
      async () => {
        const english = role === "staff";
        await page.setViewportSize({ width: english ? 390 : 1280, height: 850 });
        await page.addInitScript(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          english ? "en" : "zh",
        );
        const animals = [
          {
            id: crypto.randomUUID(),
            name: "Fixture Cat",
            nameEn: "Fixture",
            type: "cat",
            publicationState: "published",
          },
          {
            id: crypto.randomUUID(),
            name: "Fixture Dog",
            nameEn: null,
            type: "dog",
            publicationState: "draft",
          },
        ];
        const declined: string[] = [];
        fake.respond("/rest/v1/rpc/admin_photo_backlog", async (request) => {
          const skipped = new Set<string>((await request.json()).p_skip ?? []);
          const visible = animals.filter(
            (animal) => !skipped.has(animal.id) && !declined.includes(animal.id),
          );
          return Response.json({
            remaining: visible.length,
            animal: visible[0]
              ? {
                  id: visible[0].id,
                  name: visible[0].name,
                  nameEn: visible[0].nameEn,
                  type: visible[0].type,
                  publicationState: visible[0].publicationState,
                }
              : null,
          });
        });
        fake.respond("/rest/v1/rpc/decline_animal_public_photo", async (request) => {
          declined.push((await request.json()).p_animal);
          return Response.json({ kind: "declined" });
        });
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin?section=cat&missingPhoto=true&combined=true&backlog=photo`);
        await page.getByRole("heading", { name: /Fixture Cat/ }).waitFor();
        await page
          .getByRole("button", { name: english ? "Skip for now" : "\u66ab\u6642\u8df3\u904e" })
          .press("Enter");
        await page.getByRole("heading", { name: "Fixture Dog" }).waitFor();
        await page
          .getByRole("button", {
            name: english ? "No public photo" : "\u6c92\u6709\u516c\u958b\u76f8\u7247",
          })
          .press("Enter");
        await page
          .getByText(english ? "No animals are waiting" : "\u6c92\u6709\u5f85\u88dc\u76f8\u7247")
          .waitFor();
        expect(declined).toEqual([animals[1]!.id]);
        expect(animals[0]!.publicationState).toBe("published");
      },
      TEST_TIMEOUT,
    );
  }
});

describe("content publication date review", () => {
  for (const role of ["admin", "staff"] as const) {
    test(
      `${role} can preview, update, reschedule and archive content from the review queue`,
      async () => {
        const english = role === "staff";
        await page.setViewportSize({ width: english ? 390 : 1280, height: 850 });
        await page.addInitScript(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          english ? "en" : "zh",
        );
        const id = crypto.randomUUID();
        const content = {
          id,
          slug: "fixture-event",
          publishedSlug: "fixture-live-event",
          title: "Fixture community event",
          type: "event",
          status: "published",
          version: 4,
          summary: "Fixture preview summary",
          body: "Fixture public body",
          effectiveFrom: "2026-01-01T01:00:00Z",
          effectiveUntil: "2026-01-02T01:00:00Z",
          contentClass: "verified",
          sourceReference: "Fixture source",
          contentOwner: "Fixture team",
          publishedAt: "2026-01-01T01:00:00Z",
          links: [],
          media: [],
          updates: [],
          socialCopies: [],
          notificationDrafts: [],
        };
        const mutations: string[] = [];
        const draftId = crypto.randomUUID();
        fake.respond("/rest/v1/rpc/editorial_quality_queue", async (request) => {
          const args = await request.json();
          expect(args.p_actor).toBe(ACCOUNTS[role]!.id);
          const inQueue =
            content.status !== "archived" &&
            (args.p_quality === "expired"
              ? Date.parse(content.effectiveUntil) < Date.now()
              : args.p_quality === "scheduled" && Date.parse(content.effectiveFrom) > Date.now());
          const items = inQueue
            ? [
                {
                  entity_id: id,
                  entity_kind: "content",
                  title: content.title,
                  publication_state: content.status,
                  effective_from: content.effectiveFrom,
                  effective_until: content.effectiveUntil,
                },
              ]
            : [];
          if (args.p_quality === "scheduled") {
            items.push({
              entity_id: draftId,
              entity_kind: "content",
              title: "Fixture scheduled draft",
              publication_state: "draft",
              effective_from: "2099-12-20T05:00:00.000Z",
              effective_until: "2099-12-21T05:00:00.000Z",
            });
          }
          return Response.json({ items, total: items.length });
        });
        await page.route("**/api/admin/content?*", (route) =>
          route.fulfill({
            json: { items: [], total: 0, summary: { published: 0, drafts: 0, rescueStories: 0 } },
          }),
        );
        const handleDetail: Parameters<Page["route"]>[1] = async (route) => {
          const request = route.request();
          const endpoint = new URL(request.url()).pathname;
          if (request.method() === "GET") return route.fulfill({ json: { content } });
          const data = request.postDataJSON();
          expect(data.expectedVersion).toBe(content.version);
          if (request.method() === "PATCH") {
            content.title = data.title;
            mutations.push("update");
          } else if (endpoint.endsWith("/publication-metadata")) {
            content.effectiveFrom = data.effectiveFrom;
            content.effectiveUntil = data.effectiveUntil;
            mutations.push("reschedule");
          } else if (endpoint.endsWith("/archive")) {
            content.status = "archived";
            mutations.push("archive");
          } else throw new Error("Unexpected fixture write");
          content.version++;
          return route.fulfill({ json: { content, version: content.version } });
        };
        await page.route(`**/api/admin/content/${id}*`, handleDetail);
        await page.route(`**/api/admin/content/${id}/publication-metadata`, handleDetail);
        await page.route(`**/api/admin/content/${id}/archive`, handleDetail);
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin/content`);
        await page
          .getByRole("link", {
            name: english ? "Publication date review" : "發布日期待審",
            exact: true,
          })
          .click();
        const previewLabel = english ? "Saved version preview" : "已儲存版本預覽";
        const backLabel = english ? "Back to publication date review" : "返回發布日期待審";
        const review = page.getByRole("link", {
          name: english
            ? /^Review · (Fixture community|Updated fixture)/
            : /^審閱 · (Fixture community|Updated fixture)/,
        });
        await review.press("Enter");
        const preview = page.getByRole("dialog", { name: previewLabel });
        await preview.getByText("Fixture public body", { exact: true }).waitFor();
        expect(
          await preview
            .getByRole("link", { name: english ? "View live page" : "查看公開頁面" })
            .getAttribute("href"),
        ).toBe("/stories/fixture-live-event");
        expect(await preview.locator(".public-page a").count()).toBe(0);
        await page.keyboard.press("Escape");
        await preview.waitFor({ state: "hidden" });
        await page.waitForFunction(() => document.activeElement?.id === "content-public-preview");
        expect(mutations).toEqual([]);
        await page.keyboard.press("Enter");
        await preview
          .getByRole("button", { name: english ? "Update content" : "更新內容", exact: true })
          .press("Enter");
        await preview.waitFor({ state: "hidden" });
        await page.waitForFunction(() => document.activeElement?.id === "content-panel-basic");
        const basic = page.locator("#content-panel-basic");
        await basic
          .getByLabel(english ? "Title" : "標題", { exact: true })
          .fill("Updated fixture event");
        await basic.locator('button[type="submit"]').click();
        await page.getByRole("heading", { name: "Updated fixture event", exact: true }).waitFor();

        await page.getByRole("link", { name: backLabel, exact: true }).click();
        await review.press("Enter");
        await preview
          .getByRole("button", { name: english ? "Reschedule" : "更改發布日期", exact: true })
          .press("Enter");
        const schedule = preview.locator("#content-review-schedule-start");
        await page.waitForFunction(
          () => document.activeElement?.id === "content-review-schedule-start",
        );
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => document.activeElement?.getAttribute("type"))).toBe(
          "datetime-local",
        );
        await schedule.fill("2099-12-18T13:00");
        const metadata = schedule.locator("xpath=ancestor::form");
        const endDate = metadata.locator('input[type="datetime-local"]').nth(1);
        await endDate.fill("2099-12-17T13:00");
        await metadata.getByRole("alert").waitFor();
        expect(await endDate.getAttribute("aria-invalid")).toBe("true");
        await metadata.locator('button[type="submit"]').press("Enter");
        expect(mutations).toEqual(["update"]);
        await endDate.fill("2099-12-19T13:00");
        const savedDates = page.waitForResponse(
          (response) =>
            response.url().endsWith("/publication-metadata") &&
            response.request().method() === "PUT",
        );
        await metadata.locator('button[type="submit"]').press("Enter");
        expect((await savedDates).ok()).toBe(true);
        expect(content.effectiveFrom).toBe("2099-12-18T05:00:00.000Z");
        await preview
          .getByText(english ? "Schedule saved." : "已儲存排期。", { exact: true })
          .waitFor();
        expect(
          await preview
            .getByRole("link", { name: english ? "View live page" : "查看公開頁面" })
            .count(),
        ).toBe(0);
        await page.keyboard.press("Escape");
        await preview.waitFor({ state: "hidden" });
        await page.getByRole("link", { name: backLabel, exact: true }).click();
        await page
          .getByText(english ? "No content matches this queue." : "沒有符合條件的內容。", {
            exact: true,
          })
          .waitFor();
        await page
          .getByRole("link", { name: english ? "Scheduled" : "已排期", exact: true })
          .click();
        await page.getByRole("heading", { name: "Updated fixture event", exact: true }).waitFor();
        await page
          .getByText(
            english ? "Published · will go live as scheduled" : "已發布 · 將於排期時間公開",
            { exact: true },
          )
          .waitFor();
        const archive = english ? "Archive" : "封存";
        await page
          .getByText(english ? "Draft · needs publishing" : "草稿 · 待發布", { exact: true })
          .waitFor();
        await review.press("Enter");
        await preview.getByRole("button", { name: archive, exact: true }).press("Enter");
        const confirmation = page.getByRole("alertdialog");
        await page.keyboard.press("Escape");
        await confirmation.waitFor({ state: "hidden" });
        await page.waitForFunction(() => document.activeElement?.id === "content-review-archive");
        await page.keyboard.press("Enter");
        await confirmation.getByRole("button", { name: archive, exact: true }).press("Enter");
        await confirmation.waitFor({ state: "hidden" });
        const remaining = page.getByRole("link", {
          name: english ? "Review · Fixture scheduled draft" : "審閱 · Fixture scheduled draft",
          exact: true,
        });
        await remaining.waitFor();
        await review.waitFor({ state: "hidden" });
        expect(new URL(page.url()).searchParams.get("quality")).toBe("scheduled");
        await page.waitForFunction(() =>
          document.activeElement?.getAttribute("aria-label")?.endsWith("Fixture scheduled draft"),
        );
        expect(mutations).toEqual(["update", "reschedule", "archive"]);
      },
      TEST_TIMEOUT,
    );
  }
});

describe("content bulk editing", () => {
  test(
    "applies the chosen field only to selected versions and reports partial success",
    async () => {
      await signInAsAdminAndOpenDashboard();
      const rows = ["First", "Second"].map((title, i) => ({
        id: `content-${i}`,
        title,
        slug: title.toLowerCase(),
        type: "event",
        status: "draft",
        version: i + 2,
        contentClass: "unreviewed",
        contentOwner: "Original",
        sourceReference: `Source ${i}`,
        effectiveFrom: null,
        effectiveUntil: null,
      }));
      await page.route("**/api/admin/content?*", (route) =>
        route.fulfill({
          json: {
            items: rows,
            total: 2,
            summary: { published: 1, drafts: 2, rescueStories: 0 },
          },
        }),
      );
      const writes: Array<{ id: string; body: Record<string, unknown> }> = [];
      await page.route("**/api/admin/content/*/publication-metadata", async (route) => {
        const id = new URL(route.request().url()).pathname.split("/").at(-2)!;
        const body = route.request().postDataJSON();
        writes.push({ id, body });
        if (id === rows[0].id) {
          rows[0].contentOwner = body.contentOwner;
          rows[0].version++;
        }
        await route.fulfill({ status: id === rows[0].id ? 200 : 409, json: {} });
      });
      await page.goto(`${APP}/admin/content`);
      const title = page.getByRole("link", { name: "First", exact: true });
      await title.waitFor();
      expect(await title.getAttribute("href")).toBe("/admin/content/content-0");
      await page.setViewportSize({ width: 390, height: 844 });
      await title.waitFor();
      expect(await page.getByRole("table").count()).toBe(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.getByText("其他內容管理", { exact: true }).click();
      await page.getByRole("link", { name: "年度報告", exact: true }).waitFor();
      await page.getByLabel("搜尋", { exact: true }).fill("First");
      await page.getByRole("button", { name: "清除搜尋及篩選" }).click();
      expect(await page.getByLabel("搜尋", { exact: true }).inputValue()).toBe("");
      await page.getByRole("button", { name: "批次編輯", exact: true }).click();
      await page.getByRole("button", { name: "選取本頁", exact: true }).click();
      await page.getByLabel("新值", { exact: true }).fill("Editorial team");
      await page.getByRole("button", { name: "套用至 2 篇內容" }).click();
      const report = page.getByRole("alert").filter({ hasText: "已儲存 1 篇內容" });
      await report.getByText("Second", { exact: true }).waitFor();
      expect(
        writes.map(({ body }) => [body.expectedVersion, body.contentOwner, body.sourceReference]),
      ).toEqual([
        [2, "Editorial team", "Source 0"],
        [3, "Editorial team", "Source 1"],
      ]);
      expect(await page.getByRole("checkbox", { name: "選取 First" }).isChecked()).toBe(false);
      await page.getByRole("checkbox", { name: "選取 First" }).check();
      await page.getByLabel("更改欄位").selectOption("sourceReference");
      await page.getByLabel("新值", { exact: true }).fill("Updated source");
      await page.getByRole("button", { name: "套用至 1 篇內容" }).click();
      await page.getByRole("status").filter({ hasText: "已儲存 1 篇內容。" }).waitFor();
      expect(writes[2]).toMatchObject({
        id: "content-0",
        body: {
          expectedVersion: 3,
          contentOwner: "Editorial team",
          sourceReference: "Updated source",
        },
      });
    },
    TEST_TIMEOUT,
  );
});

describe("layout and keyboard", () => {
  test(
    "the dashboard fits a phone viewport without horizontal scrolling",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await signInAsAdminAndOpenDashboard();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "the login form works from the keyboard alone",
    async () => {
      await page.goto(`${APP}/admin/login`);
      await page.locator("#admin-login-email").focus();
      await page.keyboard.type("admin@e2e.test");
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => document.activeElement?.id);
      // A "forgot password" link may sit between the fields; step until the password field.
      if (focused !== "admin-login-password") await page.locator("#admin-login-password").focus();
      await page.keyboard.type(E2E_PASSWORD);
      await page.keyboard.press("Enter");
      await page.waitForURL(SIGN_IN_LANDING);
    },
    TEST_TIMEOUT,
  );
});

// Intercept publication requests from the packaged editor so tests can control when another
// staff member edits the draft and when delayed responses arrive.

type EditorCommand = Record<string, unknown>;
type EditorFulfill = (json: unknown, status?: number) => Promise<unknown>;
type EditorReviewClassification = "approved" | "demo" | "needs_review";
type EditorReview = { classification: EditorReviewClassification; evidence: string };

type EditorFixture = {
  id: string;
  body: Record<string, unknown>;
  revision: number;
  versions: { id: string; revision: number; created_at: string }[];
  review: EditorReview | null;
  publicationState: "draft" | "published" | "unpublished";
  publishedVersionId: string | null;
  commands: EditorCommand[];
};

const EDITOR_TIMESTAMP = "2026-11-11T03:00:00Z";

function editorFixture(overrides: Record<string, unknown> = {}): EditorFixture {
  const id = crypto.randomUUID();
  const body: Record<string, unknown> = {
    name: "甲甲",
    name_en: null,
    type: "dog",
    gender: "female",
    age: "2 歲",
    age_en: null,
    status: "available",
    adoption_eligible: true,
    sponsorship_eligible: true,
    description: "舊故事",
    description_en: null,
    notes: null,
    notes_en: null,
    publication_state: "draft",
    public_profile: {},
    image_url: null,
    draft_image_path: null,
    gallery: [],
    ...overrides,
  };
  return {
    id,
    body,
    revision: 4,
    versions: [],
    review: { classification: "approved", evidence: "職員現場紀錄" },
    publicationState: "draft",
    publishedVersionId: null,
    commands: [],
  };
}

/** Canonical animal row for the editor's `read` command (animal body plus server-owned columns). */
function editorAnimal(fixture: EditorFixture) {
  return {
    ...fixture.body,
    id: fixture.id,
    publication_state: fixture.publicationState,
    retired_at: null,
    created_at: EDITOR_TIMESTAMP,
    updated_at: EDITOR_TIMESTAMP,
  };
}

/**
 * Replaces the publication API with a stateful fixture. Commands behave like the real endpoint:
 * every mutation is revision-fenced, publish records one version per revision, and the read
 * command returns the same shape the route assembles (animal + draft + versions + saved review).
 * A test can intercept a command first by returning `true` from `handle`.
 */
async function bindEditorFixture(
  fixture: EditorFixture,
  handle?: (command: EditorCommand, fulfill: EditorFulfill) => Promise<boolean> | boolean,
) {
  await page.route("**/api/admin/animals/publication/", async (route) => {
    const command = route.request().postDataJSON() as EditorCommand;
    fixture.commands.push(command);
    const fulfill: EditorFulfill = (json, status = 200) => route.fulfill({ status, json });
    if (handle && (await handle(command, fulfill))) return;
    const kind = command.kind;
    if (kind === "read")
      return fulfill({
        animal: editorAnimal(fixture),
        draft: { body: fixture.body, revision: fixture.revision },
        versions: fixture.versions,
        review: fixture.review,
      });
    if (kind === "preview")
      return fulfill({
        preview_id: crypto.randomUUID(),
        revision: fixture.revision,
        body: structuredClone(fixture.body),
      });
    if (kind === "save") {
      if (command.expected_revision !== fixture.revision)
        return fulfill({ error: { code: "stale_draft", message: "The draft has changed" } }, 409);
      fixture.body = command.body as Record<string, unknown>;
      fixture.revision += 1;
      return fulfill({ kind: "saved", animal_id: fixture.id, revision: fixture.revision });
    }
    if (kind === "publish_with_review") {
      if (command.expected_revision !== fixture.revision)
        return fulfill({ error: { code: "stale_draft", message: "The draft has changed" } }, 409);
      if (fixture.publishedVersionId)
        // The same revision is published once; a repeat replays its version instead of adding one.
        return fulfill({
          kind: "published",
          version_id: fixture.publishedVersionId,
          replayed: true,
        });
      const version = {
        id: crypto.randomUUID(),
        revision: fixture.revision,
        created_at: new Date().toISOString(),
      };
      fixture.versions.push(version);
      fixture.publishedVersionId = version.id;
      fixture.publicationState = "published";
      fixture.review = { classification: "approved", evidence: String(command.source ?? "") };
      return fulfill({ kind: "published", version_id: version.id });
    }
    if (kind === "mark_unpublishable") {
      if (command.expected_revision !== fixture.revision)
        return fulfill({ error: { code: "stale_draft", message: "The draft has changed" } }, 409);
      fixture.review = { classification: "demo", evidence: "示範資料（不可發布）" };
      return fulfill({ result: { kind: "mark_unpublishable", revision: fixture.revision } });
    }
    if (kind === "unpublish") {
      if (command.expected_revision !== fixture.revision)
        return fulfill({ error: { code: "stale_draft", message: "The draft has changed" } }, 409);
      fixture.publicationState = "unpublished";
      fixture.revision += 1;
      return fulfill({
        kind: "visibility",
        publication_state: "unpublished",
        revision: fixture.revision,
      });
    }
    if (kind === "copy") {
      if (command.expected_revision !== fixture.revision)
        return fulfill({ error: { code: "stale_draft", message: "The draft has changed" } }, 409);
      fixture.revision += 1;
      return fulfill({ revision: fixture.revision });
    }
    throw new Error(`Unexpected editor command ${String(kind)}`);
  });
}

const editorName = () => page.locator("input[name=name]");
describe("animals needs attention", () => {
  for (const role of ["admin", "staff"] as const) {
    test(
      `${role} can use the attention queue to prepare an animal draft`,
      async () => {
        const english = role === "staff";
        await page.setViewportSize({ width: english ? 390 : 1280, height: 850 });
        await page.addInitScript(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          english ? "en" : "zh",
        );
        const source = "https://example.invalid/fixture-dog.jpg";
        const animal = editorFixture({ image_url: source, description: "" });
        animal.publicationState = "published";
        const listRow = () => ({
          ...editorAnimal(animal),
          needs_photo: false,
          needs_profile: !animal.body.description,
          needs_publish_review: true,
        });
        const listResponse = () => {
          const rows = [listRow()];
          return Response.json(rows, {
            headers: { "content-range": rows.length ? "0-0/1" : "*/0" },
          });
        };
        fake.respond("/rest/v1/animals", listResponse);
        fake.respond("/rest/v1/animal_admin_attention", listResponse);
        await bindEditorFixture(animal);
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin?section=dog`);
        expect(
          await page.getByText(english ? "Bulk photo framing" : "批量置中及縮放").count(),
        ).toBe(0);
        await page
          .getByRole("button", { name: english ? "Needs attention" : "需要處理", exact: true })
          .click();
        const filter = page.getByLabel(english ? /^Attention filter/ : /^待處理項目/);
        await filter.waitFor();
        expect(await filter.locator('option[value="framing"]').count()).toBe(0);
        await filter.selectOption("profile");
        await page
          .getByRole("link", { name: english ? "Add description" : "補寫簡介", exact: true })
          .filter({ visible: true })
          .click();
        await page.waitForURL(/#animal-description$/);
        await page.locator("#animal-description").fill("Fixture profile text");
        await page
          .getByRole("button", { name: english ? "Save draft" : "儲存草稿", exact: true })
          .click();
        const readiness = page.getByRole("region", {
          name: english ? "Publish readiness" : "發布前檢查",
        });
        await readiness
          .getByText(english ? "Draft saved" : "草稿已儲存", { exact: true })
          .waitFor();
        const publish = page.getByRole("button", {
          name: english ? "Publish" : "發布",
          exact: true,
        });
        expect(await publish.isDisabled()).toBe(true);
        await page.getByRole("button", { name: english ? "Preview" : "預覽", exact: true }).click();
        await readiness
          .getByText(english ? "Current version previewed" : "已預覽目前版本", { exact: true })
          .waitFor();
        await publish.click();
        const dialog = page.getByRole("alertdialog");
        await dialog.waitFor();
        await dialog
          .getByRole("button", { name: english ? "Cancel" : "取消", exact: true })
          .click();
        await dialog.waitFor({ state: "hidden" });
        expect(animal.commands.some((command) => command.kind === "publish_with_review")).toBe(
          false,
        );
        expect(animal.body.description).toBe("Fixture profile text");
      },
      TEST_TIMEOUT,
    );
  }
});

const editorSave = () => page.getByRole("button", { name: "儲存草稿", exact: true });
const editorPublish = () => page.getByRole("button", { name: "發布", exact: true });
const publishBarSection = () =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "發布", exact: true }) })
    .last();
const previewArticle = () => page.getByRole("article", { name: "已儲存版本預覽" });

/** Shows the saved version: publishing stays disabled until staff have previewed it. */
async function previewSavedVersion() {
  await page.getByRole("button", { name: "預覽", exact: true }).click();
  await previewArticle().waitFor();
}

/** Previews the saved version, presses Publish and confirms the dialog that names its source. */
async function previewAndPublish() {
  await previewSavedVersion();
  await editorPublish().click();
  const dialog = page.getByRole("alertdialog", { name: "發布此版本？" });
  await dialog.getByRole("button", { name: "確認發布", exact: true }).click();
  // Radix keeps the dialog in the DOM through its close animation.
  await dialog.waitFor({ state: "hidden" });
}

/** Signs in, opens the synthetic animal, and waits until the draft read has rendered the form. */
async function openEditor(fixture: EditorFixture, search = "") {
  await signInAsAdminAndOpenDashboard();
  await page.goto(`${APP}/admin/animals/${fixture.id}/edit${search}`);
  await editorName().waitFor();
  await editorSave().waitFor();
}

/**
 * Completed years between a stored birthday and today, counted in Hong Kong exactly as the
 * public projection does. The test host's own timezone must not decide whether the birthday
 * has passed yet.
 */
function hongKongFullYearsSince(isoDate: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") =>
    Number(parts.find((item) => item.type === type)?.value);
  const [bornYear, bornMonth, bornDay] = isoDate.split("-").map(Number);
  const years = part("year") - bornYear;
  return (
    years -
    Number(part("month") < bornMonth || (part("month") === bornMonth && part("day") < bornDay))
  );
}

/** Polls a fixture-side condition without assuming how many requests the page makes. */
async function until(condition: () => boolean, description: string) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (condition()) return;
    await page.waitForTimeout(50);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

describe("animal editor follow-up regressions", () => {
  test(
    "a demo-marked draft disables publish until an explicit review approves the revision",
    async () => {
      const fixture = editorFixture();
      await bindEditorFixture(fixture);
      const reviewRequests: EditorCommand[] = [];
      await page.route("**/api/admin/content-review", async (route) => {
        const request = route.request().postDataJSON() as EditorCommand;
        reviewRequests.push(request);
        fixture.review = {
          classification: request.classification as EditorReviewClassification,
          evidence: String(request.evidence ?? ""),
        };
        return route.fulfill({ json: { kind: "recorded" } });
      });
      await openEditor(fixture);

      // Mark the saved revision as demo through the disclosure under the publish bar.
      await page.getByText("標記為示範資料（不可發布）", { exact: true }).click();
      await page.getByRole("button", { name: "標記為示範資料", exact: true }).click();
      await until(() => fixture.review?.classification === "demo", "the demo mark response");

      // A reload shows the saved demo classification, not just the in-memory notice.
      await page.reload();
      await editorName().waitFor();
      await editorPublish().waitFor();
      expect(await editorPublish().isDisabled()).toBe(true);
      expect(
        await page.getByText("示範資料（不可發布）", { exact: false }).count(),
      ).toBeGreaterThan(0);

      // The only way out is an explicit review of this stored revision.
      await page.getByLabel("分類", { exact: true }).selectOption("approved");
      await page.getByRole("button", { name: "職員現場紀錄", exact: true }).click();
      await page.getByRole("button", { name: "記錄此版本審核", exact: true }).click();
      await page.getByText("此版本的審核已記錄。公開內容尚未改動。", { exact: false }).waitFor();
      expect(reviewRequests[0]).toMatchObject({
        entity_kind: "animal",
        classification: "approved",
      });
      expect(reviewRequests[0].revision_key).toBe("4");

      await page.reload();
      await editorName().waitFor();
      await editorPublish().waitFor();
      // Approved: the only thing left before publishing is the preview every version needs.
      await previewSavedVersion();
      expect(await editorPublish().isDisabled()).toBe(false);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a preview answered for an older revision is discarded instead of being labelled current",
    async () => {
      const fixture = editorFixture();
      let releasePreview!: () => void;
      const previewGate = new Promise<void>((resolve) => {
        releasePreview = resolve;
      });
      let previewRequested!: () => void;
      const requested = new Promise<void>((resolve) => {
        previewRequested = resolve;
      });
      let previewAnswered!: () => void;
      const answered = new Promise<void>((resolve) => {
        previewAnswered = resolve;
      });
      await bindEditorFixture(fixture, async (command, fulfill) => {
        if (command.kind !== "preview") return false;
        // Capture the revision this preview is about, then hold the response until the draft
        // has moved on through a save — the race the report reproduced.
        const revision = fixture.revision;
        const body = structuredClone(fixture.body);
        previewRequested();
        await previewGate;
        await fulfill({ preview_id: crypto.randomUUID(), revision, body });
        previewAnswered();
        return true;
      });
      await openEditor(fixture);

      await page.getByRole("button", { name: "預覽", exact: true }).click();
      await requested;
      await editorName().fill("乙乙");
      await editorSave().click();
      await page.getByRole("status").filter({ hasText: "草稿已儲存" }).waitFor();
      releasePreview();
      await answered;
      await page.waitForTimeout(250);

      // The stored draft revision is now 5 and the form shows 乙乙, so a preview of revision 4
      // must not appear as "saved version 5" with the older name.
      expect(await previewArticle().count()).toBe(0);
      expect(await editorName().inputValue()).toBe("乙乙");
      expect(fixture.commands.filter((command) => command.kind === "preview")[0]).toMatchObject({
        animal_id: fixture.id,
      });
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a refused publish keeps the chosen source and note, then retries the refreshed revision",
    async () => {
      const fixture = editorFixture();
      let refusePublish = true;
      await bindEditorFixture(fixture, async (command, fulfill) => {
        if (command.kind !== "publish_with_review" || !refusePublish) return false;
        refusePublish = false;
        // Another editor saves between our draft load and our publish click.
        fixture.body = { ...fixture.body, name: "其他職員更新" };
        fixture.revision += 1;
        await fulfill({ error: { code: "stale_draft", message: "The draft has changed" } }, 409);
        return true;
      });
      await openEditor(fixture);

      const source = publishBarSection().locator("select");
      await source.selectOption("medical_report");
      await page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "發布", exact: true }) })
        .getByLabel("說明", { exact: true })
        .fill("診所覆診紀錄 A");
      await previewAndPublish();
      await page.waitForFunction(
        () =>
          (document.querySelector("input[name=name]") as HTMLInputElement | null)?.value ===
          "其他職員更新",
      );

      // Re-reading the draft must not reset the staff's chosen review evidence.
      expect(await source.inputValue()).toBe("medical_report");
      await page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "發布", exact: true }) })
        .getByLabel("說明", { exact: true })
        .waitFor();

      // The refused attempt discarded the preview, so the refreshed revision is previewed again.
      await previewAndPublish();
      await page.getByRole("status").filter({ hasText: "已發布" }).waitFor();
      const publishes = fixture.commands.filter(
        (command) => command.kind === "publish_with_review",
      );
      expect(
        publishes.map((command) => [command.expected_revision, command.source, command.note]),
      ).toEqual([
        [4, "medical_report", "診所覆診紀錄 A"],
        [5, "medical_report", "診所覆診紀錄 A"],
      ]);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a refused unpublish re-reads the draft and confirms again with the latest revision",
    async () => {
      const fixture = editorFixture({ publication_state: "published" });
      fixture.publicationState = "published";
      fixture.versions = [{ id: "version-4", revision: 4, created_at: EDITOR_TIMESTAMP }];
      await bindEditorFixture(fixture);
      await openEditor(fixture);

      // Unsaved local field the staff member must not lose while the conflict is resolved.
      await editorName().fill("未儲存的新名");
      // Another editor saves the draft first.
      fixture.body = { ...fixture.body, name: "其他職員更新" };
      fixture.revision += 1;

      await page.locator("summary").filter({ hasText: "更多操作" }).click();
      await page.getByRole("button", { name: "暫停公開", exact: true }).click();
      const dialog = page.getByRole("alertdialog");
      const confirm = dialog.getByRole("button", { name: "暫停公開", exact: true });
      const readsBefore = fixture.commands.filter((command) => command.kind === "read").length;
      await confirm.click();
      await dialog.getByRole("alert").waitFor();
      // The editor re-reads the draft before the same dialog can be confirmed again.
      await until(
        () => fixture.commands.filter((command) => command.kind === "read").length > readsBefore,
        "the conflict re-read",
      );
      expect(await editorName().inputValue()).toBe("未儲存的新名");

      // Same dialog, same confirm button: the second attempt must use the re-read revision.
      await confirm.click();
      await page.getByText("已暫停公開。", { exact: true }).waitFor();
      // Radix keeps the dialog in the DOM through its close animation.
      await dialog.waitFor({ state: "hidden" });
      const attempts = fixture.commands.filter((command) => command.kind === "unpublish");
      expect(attempts.map((command) => command.expected_revision)).toEqual([4, 5]);
      expect(await editorName().inputValue()).toBe("未儲存的新名");
      expect(await page.getByRole("alertdialog").count()).toBe(0);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a published revision enters the restore list at once and cannot be published twice",
    async () => {
      const fixture = editorFixture();
      await bindEditorFixture(fixture);
      await openEditor(fixture);

      await previewAndPublish();
      await page.getByRole("status").filter({ hasText: "已發布" }).waitFor();

      // The new version is offered for restore without a page reload.
      await page.getByRole("button", { name: "還原版本 4 為草稿", exact: true }).waitFor();
      expect(await editorPublish().isDisabled()).toBe(true);
      expect(fixture.versions).toHaveLength(1);

      // After reload the same live revision still cannot be published a second time.
      await page.reload();
      await editorName().waitFor();
      await page.getByRole("button", { name: "還原版本 4 為草稿", exact: true }).waitFor();
      expect(await editorPublish().isDisabled()).toBe(true);
      const publishes = fixture.commands.filter(
        (command) => command.kind === "publish_with_review",
      );
      expect(publishes).toHaveLength(1);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "publishing an animal in no public catalogue explains it is on neither list",
    async () => {
      const fixture = editorFixture({ adoption_eligible: false, sponsorship_eligible: false });
      await bindEditorFixture(fixture);
      await openEditor(fixture);

      const explainsNoCatalogue = (text: string) =>
        /領養/.test(text) &&
        /助養/.test(text) &&
        /未列入|不會列出|不會出現|不會刊登|不會顯示|不在.*名單/.test(text);
      expect(explainsNoCatalogue(await page.locator("main").innerText())).toBe(true);
      expect(await page.getByRole("link", { name: /領養頁|助養頁/ }).count()).toBe(0);

      await previewAndPublish();
      await page.getByRole("status").filter({ hasText: "已發布" }).waitFor();
      // Publication is still recorded, but the success must not claim a public page changed.
      const publishedText = await page.locator("main").innerText();
      expect(explainsNoCatalogue(publishedText)).toBe(true);
      expect(publishedText).toContain("領養及助養頁面均不會列出此動物。");
      expect(publishedText).not.toContain("公開頁面已更新");
      expect(await page.getByRole("link", { name: /領養頁|助養頁/ }).count()).toBe(0);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a draft saves from a date of birth and sends the derived age without a typed one",
    async () => {
      const birthday = "2023-06-15";
      // The report's path is a blank profile: staff record the birthday instead of typing an age.
      const fixture = editorFixture({ age: "", age_en: null, public_profile: {} });
      await bindEditorFixture(fixture);
      await openEditor(fixture);

      await page.getByText("公開資料", { exact: true }).click();
      await page.locator("#profile-birthday").fill(birthday);
      await editorSave().click();
      await page.getByRole("status").filter({ hasText: "草稿已儲存" }).waitFor();
      const saves = fixture.commands.filter((command) => command.kind === "save");
      expect(saves).toHaveLength(1);
      const body = saves[0].body as Record<string, unknown>;
      expect(body.public_profile).toMatchObject({ birthday });
      const age = String(body.age ?? "");
      expect(age.trim()).not.toBe("");
      expect(age).toContain(String(hongKongFullYearsSince(birthday)));
      expect(await page.getByText("請填寫年齡", { exact: false }).count()).toBe(0);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "a rejected story opens its group and focuses the field on a phone",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      const fixture = editorFixture();
      await bindEditorFixture(fixture);
      await openEditor(fixture);

      await page.getByText("公開資料", { exact: true }).click();
      const story = page.locator("#profile-story");
      await story.fill("甲".repeat(8001));
      // Collapse the group before submitting: a failed save must bring staff back to the field.
      await page.getByText("公開資料", { exact: true }).click();
      await editorSave().click();

      const alert = page
        .getByRole("alert")
        .filter({ hasText: /公開資料|牠的故事/ })
        .last();
      await alert.waitFor();
      expect(await story.isVisible()).toBe(true);
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("profile-story");
      const box = await story.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeLessThan(844);
      expect(fixture.commands.filter((command) => command.kind === "save")).toHaveLength(0);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "the English saved-version preview shows the public age and labels, not raw values",
    async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const fixture = editorFixture({
        name_en: "Juniper",
        age: "救助時約 2 歲",
        age_en: "2 years at intake",
        public_profile: { birthday: "2020-01-10", neutered: false, suitability: "experienced" },
      });
      await bindEditorFixture(fixture);
      await signInAsAdminAndOpenDashboard();
      await page.evaluate(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.goto(`${APP}/admin/animals/${fixture.id}/edit`);
      await page.getByRole("button", { name: "Preview", exact: true }).waitFor();

      await page.getByRole("button", { name: "Preview", exact: true }).click();
      const preview = page.getByRole("article", { name: "Saved version preview" });
      await preview.waitFor();
      const text = await preview.innerText();

      // The legacy free-text age must not stand in for the age the public page derives.
      expect(text).not.toContain("2 years at intake");
      // Booleans and enum keys belong to the editor's storage, not to a visitor-facing preview.
      expect(text).not.toMatch(/\bfalse\b|\btrue\b/);
      expect(text).not.toMatch(/:\s*(?:experienced|newbie)\b/);
      expect(text).toContain(String(hongKongFullYearsSince("2020-01-10")));
      expect(text).toMatch(/year/i);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "changing a field and changing it back leaves no unsaved state",
    async () => {
      const fixture = editorFixture();
      await bindEditorFixture(fixture);
      await openEditor(fixture);

      await editorName().fill("乙乙");
      await editorName().fill("甲甲");
      // Unsaved changes disable Preview; the saved draft can still be previewed.
      const preview = page.getByRole("button", { name: "預覽", exact: true });
      await preview.waitFor();
      expect(await preview.isEnabled()).toBe(true);
      expect(await page.getByText("有未儲存的修改", { exact: false }).count()).toBe(0);

      // Leaving must not ask to discard edits that no longer differ from the saved draft.
      await page.getByRole("button", { name: "取消", exact: true }).click();
      await page.waitForURL(/\/admin(\?|$)/);
      expect(await page.getByRole("alertdialog").count()).toBe(0);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "animal references and draft guidance identify the selected record",
    async () => {
      const fixture = editorFixture({
        type: "cat",
        public_profile: { code: "C-074" },
        name_en: "Koi",
      });
      fixture.publicationState = "published";
      await bindEditorFixture(fixture);
      const legacy = animalRow({ name_en: "Koi", code: null });
      await page.route("**/api/admin/animals/list?*", (route) =>
        route.fulfill({
          json: { animals: [editorAnimal(fixture), legacy], page: 1, total: 2 },
        }),
      );
      await signInAsAdminAndOpenDashboard();
      await page.evaluate(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.reload();
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page
          .getByText("Reference · C-074", { exact: true })
          .filter({ visible: true })
          .waitFor();
        await page
          // A record without a code shows a short reference, not the whole UUID.
          .getByText(`Reference · ${shortRecordReference(legacy.id)}`, { exact: true })
          .filter({ visible: true })
          .waitFor();
      }
      await page
        .getByText("More actions", { exact: true })
        .filter({ visible: true })
        .first()
        .click();
      await page.getByRole("button", { name: "Archive", exact: true }).click();
      await page.getByRole("alertdialog", { name: /Koi.*C-074/ }).waitFor();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("link", { name: "Edit", exact: true }).first().click();
      await page.getByText("Reference · C-074", { exact: true }).waitFor();
      const save = page.getByRole("button", { name: "Save draft" });
      expect(await save.getAttribute("aria-describedby")).toBe("animal-save-hint");
      expect(await page.locator("#animal-save-hint").innerText()).toContain(
        "preview the saved draft and publish",
      );
      await page.getByLabel("Estimated age", { exact: true }).fill("7");
      await page.getByLabel("Age unit", { exact: true }).selectOption("months");
      await page.getByLabel("Chinese name *", { exact: true }).fill("小白");
      await save.click();
      await page.getByText(/Draft saved.*public information has not changed/).waitFor();
      expect(fixture.body.age).toBe("7個月");
      expect(fixture.publicationState).toBe("published");
      expect(fixture.versions).toHaveLength(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "sign-in validation and recovery follow the selected language and focus",
    async () => {
      await page.goto(`${APP}/admin/login`);
      await page.getByRole("button", { name: "English" }).click();
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.getByText("Enter your email address.").waitFor();
      await page.getByLabel("Email", { exact: true }).fill("wrong");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.getByText(/Enter an address in the format/).waitFor();
      await page.getByRole("button", { name: "Forgot password?" }).click();
      expect(await page.locator(":focus").innerText()).toBe("Reset password");
      await page.getByRole("button", { name: "Back to sign in" }).click();
      expect(await page.locator(":focus").innerText()).toBe("Forgot password?");
      expect(await page.title()).toContain("Admin sign in");
    },
    TEST_TIMEOUT,
  );

  test(
    "cancelling an edit returns to the same filtered animal list",
    async () => {
      const fixture = editorFixture({
        name: "小白",
        name_en: "UX fixture",
        adoption_eligible: false,
        sponsorship_eligible: true,
      });
      await bindEditorFixture(fixture);
      await page.route("**/api/admin/animals/list?*", (route) =>
        route.fulfill({ json: { animals: [editorAnimal(fixture)], page: 2, total: 1 } }),
      );
      const listSearch =
        "section=sponsor&q=UX&status=available&page=2&archived=true&missingPhoto=true";

      await signInAsAdminAndOpenDashboard();
      await page.goto(`${APP}/admin?${listSearch}`);
      const editLink = page.locator('a[href*="/edit"]').first();
      await editLink.waitFor();
      await editLink.click();
      await editorName().waitFor();

      // The originating list state travels on the editor URL (so a reload keeps it too).
      const editorSearch = new URL(page.url()).searchParams;
      for (const [key, value] of new URLSearchParams(listSearch)) {
        expect(`${key}=${editorSearch.get(key)}`).toBe(`${key}=${value}`);
      }

      await page.getByRole("button", { name: "取消", exact: true }).click();
      await page.waitForURL(/\/admin(\?|$)/);
      const returnedSearch = new URL(page.url()).searchParams;
      for (const [key, value] of new URLSearchParams(listSearch)) {
        expect(`${key}=${returnedSearch.get(key)}`).toBe(`${key}=${value}`);
      }
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "saved private photos render as staff-only thumbnails and signed URLs are not saved",
    async () => {
      const fixture = editorFixture();
      const mainPath = `${fixture.id}/${crypto.randomUUID()}/private-main.jpg`;
      const galleryPath = `${fixture.id}/${crypto.randomUUID()}/gallery-1.jpg`;
      const mainThumbnail = `${fake.url}/storage/v1/object/sign/animal-draft-images/${mainPath}?token=e2e`;
      const galleryThumbnail = `${fake.url}/storage/v1/object/sign/animal-draft-images/${galleryPath}?token=e2e`;
      for (const url of [mainThumbnail, galleryThumbnail]) {
        await page.route(url, (route) =>
          route.fulfill({ contentType: "image/png", body: fixturePng }),
        );
      }
      Object.assign(fixture.body, {
        draft_image_path: mainPath,
        gallery: [
          {
            id: "gallery-1",
            draft_path: galleryPath,
            url: null,
            alt_zh: "第一張",
            alt_en: "Gallery one",
            source: "測試",
            review_status: "pending",
            focal_x: 50,
            focal_y: 50,
            sort_order: 0,
          },
        ],
      });
      await bindEditorFixture(fixture, async (command, fulfill) => {
        if (command.kind !== "read") return false;
        await fulfill({
          animal: editorAnimal(fixture),
          draft: { body: fixture.body, revision: fixture.revision },
          versions: fixture.versions,
          review: fixture.review,
          // The read command resolves the paths to short-lived signed URLs. The editor must
          // only display them: they are never written back into the saved draft.
          draft_photo_urls: { [mainPath]: mainThumbnail, [galleryPath]: galleryThumbnail },
        });
        return true;
      });
      await openEditor(fixture);

      const mainPhoto = page.locator("#animal-photo").locator("xpath=..");
      const galleryCard = page.locator("form article").first();
      for (const photo of [
        mainPhoto.locator(`img[src="${mainThumbnail}"]`),
        galleryCard.locator(`img[src="${galleryThumbnail}"]`),
      ]) {
        await photo.evaluate((image: HTMLImageElement) => image.decode());
      }
      expect(
        await page.getByRole("button", { name: "移除", exact: true }).first().isEnabled(),
      ).toBe(true);

      await galleryCard.getByLabel(/中文替代文字/).fill("第一張（已核對）");
      await editorSave().click();
      await page.getByRole("status").filter({ hasText: "草稿已儲存" }).waitFor();
      const saves = fixture.commands.filter((command) => command.kind === "save");
      expect(saves).toHaveLength(1);
      const serialized = JSON.stringify(saves[0].body);
      expect(serialized).not.toContain("token=e2e");
      expect(serialized).not.toContain(mainThumbnail);
      expect(serialized).not.toContain(galleryThumbnail);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("action center and operation undo", () => {
  type BulkItemStatus = "pending" | "succeeded" | "skipped" | "conflict" | "failed";
  type TagItem = {
    entityId: string;
    status: BulkItemStatus;
    reasonCode: string | null;
    beforeTags: string[];
    afterTags: string[];
    expectedVersion: number | null;
  };

  async function signInEnglish(email: string) {
    await page.goto(`${APP}/admin/login`);
    await page.getByRole("button", { name: "English" }).click();
    await signIn(email);
  }

  test(
    "admin reviews partial work, retries pending items, and undoes the batch",
    async () => {
      const now = Date.now();
      const createdAt = new Date(now - 60_000).toISOString();
      const expiresAt = new Date(now + 3_600_000).toISOString();
      const tagOperationId = "c1000000-0000-4000-8000-000000000001";
      const reviewOperationId = "c1000000-0000-4000-8000-000000000002";
      const tagState = {
        undoneAt: null as string | null,
        applyCalls: 0,
        undoRpcCalls: 0,
        items: [
          {
            entityId: "d1000000-0000-4000-8000-000000000001",
            status: "pending" as BulkItemStatus,
            reasonCode: null,
            beforeTags: ["old"],
            afterTags: ["old", "reviewed"],
            expectedVersion: 1,
          },
          {
            entityId: "d1000000-0000-4000-8000-000000000002",
            status: "succeeded" as BulkItemStatus,
            reasonCode: null,
            beforeTags: [],
            afterTags: ["reviewed"],
            expectedVersion: 2,
          },
        ] satisfies TagItem[],
      };
      const counts = () => ({
        pendingCount: tagState.items.filter((item) => item.status === "pending").length,
        succeededCount: tagState.items.filter((item) => item.status === "succeeded").length,
      });
      const tagRaw = () => ({
        operationId: tagOperationId,
        tag: "reviewed",
        filterHash: "a".repeat(64),
        createdAt,
        expiresAt,
        state: counts().pendingCount > 0 ? "partial" : "done",
        items: tagState.items,
      });
      const tagSummary = () => {
        const current = counts();
        return {
          id: tagOperationId,
          kind: "crm_tag",
          createdAt,
          expiresAt,
          targetLabel: "reviewed",
          totalCount: 2,
          pendingCount: current.pendingCount,
          succeededCount: current.succeededCount,
          skippedCount: 0,
          conflictCount: 0,
          failedCount: 0,
          undoSupported: true,
          undoneAt: tagState.undoneAt,
          revertedCount: tagState.undoneAt ? 2 : 0,
          canRetry: current.pendingCount > 0 && !tagState.undoneAt,
          canUndo: current.succeededCount > 0 && !tagState.undoneAt,
        };
      };
      const reviewSummary = {
        id: reviewOperationId,
        kind: "animal_review",
        createdAt,
        expiresAt,
        targetLabel: null,
        totalCount: 2,
        pendingCount: 0,
        succeededCount: 1,
        skippedCount: 0,
        conflictCount: 1,
        failedCount: 0,
        undoSupported: false,
        undoneAt: null,
        revertedCount: 0,
        canRetry: false,
        canUndo: false,
      };

      fake.respond("/rest/v1/rpc/list_admin_bulk_operations", () =>
        Response.json([tagSummary(), reviewSummary]),
      );
      fake.respond("/rest/v1/rpc/get_crm_tag_bulk_operation", async (request) => {
        const { p_actor, p_operation } = (await request.json()) as {
          p_actor: string;
          p_operation: string;
        };
        expect(p_actor).toBe(ACCOUNTS.admin!.id);
        expect(p_operation).toBe(tagOperationId);
        return Response.json(tagRaw());
      });
      fake.respond("/rest/v1/rpc/apply_crm_tag_bulk_item", async (request) => {
        const { p_supporter } = (await request.json()) as { p_supporter: string };
        tagState.applyCalls++;
        const item = tagState.items.find((entry) => entry.entityId === p_supporter);
        expect(item?.status).toBe("pending");
        if (item) item.status = "succeeded";
        return Response.json({
          entityId: p_supporter,
          status: "succeeded",
          reasonCode: null,
        });
      });
      fake.respond("GET /rest/v1/admin_operation_reversal", () =>
        Response.json(
          tagState.undoneAt ? [{ reverted_count: 2, created_at: tagState.undoneAt }] : [],
        ),
      );
      fake.respond("/rest/v1/rpc/undo_crm_tag_bulk_operation", async (request) => {
        const { p_actor, p_operation } = (await request.json()) as {
          p_actor: string;
          p_operation: string;
        };
        expect(p_actor).toBe(ACCOUNTS.admin!.id);
        expect(p_operation).toBe(tagOperationId);
        tagState.undoRpcCalls++;
        tagState.undoneAt = new Date().toISOString();
        return Response.json({
          kind: "crm_tag",
          operationId: tagOperationId,
          revertedCount: 2,
          undoneAt: tagState.undoneAt,
          replayed: false,
        });
      });
      fake.respond("/rest/v1/rpc/get_animal_review_bulk_operation", () =>
        Response.json({
          operationId: reviewOperationId,
          evidence: "Checked editorial evidence",
          filterHash: "b".repeat(64),
          createdAt,
          expiresAt,
          state: "done",
          items: [
            {
              entityId: "d1000000-0000-4000-8000-000000000003",
              status: "succeeded",
              reasonCode: null,
              beforeClassification: null,
              afterClassification: "needs_review",
              expectedRevision: 1,
            },
            {
              entityId: "d1000000-0000-4000-8000-000000000004",
              status: "conflict",
              reasonCode: "version_changed",
              beforeClassification: null,
              afterClassification: "needs_review",
              expectedRevision: 2,
            },
          ],
        }),
      );

      await signInEnglish("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/operations`);
      await page.getByRole("heading", { level: 1, name: "Action Center" }).waitFor();
      const tagCard = page.locator("article").filter({ hasText: "Bulk add supporter tag" });
      await tagCard.getByText("Partial", { exact: true }).waitFor();
      await tagCard.getByRole("button", { name: "View details", exact: true }).click();
      await page
        .getByRole("heading", { name: /Operation details: Bulk add supporter tag/ })
        .waitFor();
      await page.getByRole("button", { name: "Retry pending items", exact: true }).waitFor();
      await page.getByRole("button", { name: "Undo this action", exact: true }).waitFor();

      await page.getByRole("button", { name: "Retry pending items", exact: true }).click();
      let dialog = page.getByRole("alertdialog");
      await dialog.getByText("Retry the remaining items?").waitFor();
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      expect(tagState.applyCalls).toBe(0);

      await page.getByRole("button", { name: "Retry pending items", exact: true }).click();
      dialog = page.getByRole("alertdialog");
      await dialog.getByRole("button", { name: "Retry", exact: true }).click();
      await page.getByText("Pending items were processed again.", { exact: true }).waitFor();
      expect(tagState.applyCalls).toBe(1);
      await page.getByRole("button", { name: "Retry pending items", exact: true }).waitFor({
        state: "detached",
      });

      await page.getByRole("button", { name: "Undo this action", exact: true }).click();
      dialog = page.getByRole("alertdialog");
      await dialog.getByText("Undo this bulk action?").waitFor();
      await dialog.getByRole("button", { name: "Undo", exact: true }).click();
      await page.getByText("Undid 2 items.", { exact: true }).waitFor();
      expect(tagState.undoRpcCalls).toBe(1);
      await tagCard.getByText("Undone", { exact: true }).waitFor();
      await page.getByText(/Undid 2 items on /).waitFor();

      await tagCard.getByRole("button", { name: "Hide details", exact: true }).click();
      const reviewCard = page
        .locator("article")
        .filter({ hasText: "Bulk send animal drafts for review" });
      await reviewCard.getByText("Completed with issues", { exact: true }).waitFor();
      await reviewCard.getByRole("button", { name: "View details", exact: true }).click();
      await page.getByText(/Checked editorial evidence/).waitFor();
      await page.getByText(/This action cannot be undone here/).waitFor();
      expect(
        await page.getByRole("button", { name: "Undo this action", exact: true }).count(),
      ).toBe(0);
      expect(
        await page
          .getByRole("link", { name: "Open related workspace", exact: true })
          .getAttribute("href"),
      ).toBe("/admin/content?review_kind=animal&review_quality=all");
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "staff reaches Action Center through QuickNav and sees a non-undoable sponsorship result",
    async () => {
      const now = Date.now();
      const createdAt = new Date(now - 60_000).toISOString();
      const expiresAt = new Date(now + 3_600_000).toISOString();
      const operationId = "c2000000-0000-4000-8000-000000000001";
      fake.respond("/rest/v1/rpc/list_admin_bulk_operations", async (request) => {
        const { p_actor } = (await request.json()) as { p_actor: string };
        if (p_actor !== ACCOUNTS.staff!.id) return Response.json([]);
        return Response.json([
          {
            id: operationId,
            kind: "sponsorship_followup",
            createdAt,
            expiresAt,
            targetLabel: ACCOUNTS.staff!.email,
            totalCount: 1,
            pendingCount: 0,
            succeededCount: 1,
            skippedCount: 0,
            conflictCount: 0,
            failedCount: 0,
            undoSupported: false,
            undoneAt: null,
            revertedCount: 0,
            canRetry: false,
            canUndo: false,
          },
        ]);
      });
      fake.respond("GET /rest/v1/admin_user", (request) => {
        const url = new URL(request.url);
        const filter = url.searchParams.get("auth_user_id") ?? "";
        if (filter.startsWith("eq.")) {
          const id = filter.slice(3);
          const account = Object.values(ACCOUNTS).find((entry) => entry.id === id);
          if (!account?.role) return Response.json([]);
          return Response.json([
            {
              id: account.id,
              auth_user_id: account.id,
              email: account.email,
              role: account.role,
              status: account.status,
            },
          ]);
        }
        if (filter.startsWith("in.(")) {
          const ids = filter
            .slice(4, -1)
            .split(",")
            .map((value) => value.replace(/^"|"$/g, ""));
          return Response.json(
            Object.values(ACCOUNTS)
              .filter((entry) => entry.role && ids.includes(entry.id))
              .map((entry) => ({ auth_user_id: entry.id, email: entry.email })),
          );
        }
        return Response.json([]);
      });
      fake.respond("/rest/v1/rpc/get_sponsorship_followup_bulk_operation", () =>
        Response.json({
          operationId,
          assigneeUserId: ACCOUNTS.staff!.id,
          filterHash: "c".repeat(64),
          createdAt,
          expiresAt,
          state: "done",
          items: [
            {
              entityId: "e2000000-0000-4000-8000-000000000001",
              status: "succeeded",
              reasonCode: null,
              beforeAssignee: ACCOUNTS.admin!.id,
              afterAssignee: ACCOUNTS.staff!.id,
              expectedVersion: 1,
            },
          ],
        }),
      );

      await signInEnglish("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { level: 1, name: "Task overview" }).waitFor();
      await page.keyboard.press("Control+K");
      await page
        .getByRole("dialog")
        .getByPlaceholder("Search tasks, pages, settings or records…")
        .fill("Action Center");
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/operations$/);
      await page.getByRole("heading", { level: 1, name: "Action Center" }).waitFor();
      const card = page
        .locator("article")
        .filter({ hasText: "Bulk assign sponsorship follow-up owners" });
      await card.getByText("Completed", { exact: true }).waitFor();
      await card.getByRole("button", { name: "View details", exact: true }).click();
      await page
        .getByRole("region", { name: "Affected items", exact: true })
        .getByText("admin@e2e.test", { exact: true })
        .waitFor();
      await page.getByRole("link", { name: "Open related workspace", exact: true }).waitFor();
      expect(
        await page
          .getByRole("link", { name: "Open related workspace", exact: true })
          .getAttribute("href"),
      ).toBe("/admin/sponsorships?status=needs_followup");
      await page.getByText(/This action cannot be undone here/).waitFor();
      expect(
        await page.getByRole("button", { name: "Undo this action", exact: true }).count(),
      ).toBe(0);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer sees finance matching as non-undoable on a narrow viewport",
    async () => {
      const now = Date.now();
      const createdAt = new Date(now - 60_000).toISOString();
      const expiresAt = new Date(now + 3_600_000).toISOString();
      const operationId = "c3000000-0000-4000-8000-000000000001";
      fake.respond("/rest/v1/rpc/list_admin_bulk_operations", async (request) => {
        const { p_actor } = (await request.json()) as { p_actor: string };
        if (p_actor !== ACCOUNTS.treasurer!.id) return Response.json([]);
        return Response.json([
          {
            id: operationId,
            kind: "finance_bank_match",
            createdAt,
            expiresAt,
            targetLabel: null,
            totalCount: 1,
            pendingCount: 0,
            succeededCount: 1,
            skippedCount: 0,
            conflictCount: 0,
            failedCount: 0,
            undoSupported: false,
            undoneAt: null,
            revertedCount: 0,
            canRetry: false,
            canUndo: false,
          },
        ]);
      });
      fake.respond("/rest/v1/rpc/get_finance_bank_match_operation", () =>
        Response.json({
          operationId,
          fileSha256: "d".repeat(64),
          createdAt,
          expiresAt,
          state: "done",
          items: [
            {
              ordinal: 1,
              paymentId: "e3000000-0000-4000-8000-000000000001",
              bankReference: "FIXTURE-REF",
              paymentHint: "E2E-HINT",
              amountCents: 12500,
              status: "succeeded",
              reasonCode: null,
              deliveryJobId: null,
              appliedAt: createdAt,
            },
          ],
        }),
      );

      await signInEnglish("treasurer@e2e.test");
      await page.setViewportSize({ width: 390, height: 850 });
      await page.goto(`${APP}/admin/operations`);
      await page.getByRole("heading", { level: 1, name: "Action Center" }).waitFor();
      const card = page
        .locator("article")
        .filter({ hasText: "Bank statement match confirmations" });
      await card.getByText("Completed", { exact: true }).waitFor();
      await card.getByRole("button", { name: "View details", exact: true }).click();
      await page.getByText(/This action cannot be undone here/).waitFor();
      expect(
        await page
          .getByRole("link", { name: "Open related workspace", exact: true })
          .getAttribute("href"),
      ).toBe("/admin/payments#unmatched-transfers");
      expect(
        await page.getByRole("button", { name: "Undo this action", exact: true }).count(),
      ).toBe(0);
      expect(
        await page.getByRole("button", { name: "Retry pending items", exact: true }).count(),
      ).toBe(0);
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("record simplification and record-aware quick nav", () => {
  async function signInInEnglish(email: string) {
    await page.goto(`${APP}/admin/login`);
    await page.getByRole("button", { name: "English" }).click();
    await signIn(email);
  }

  test(
    "admin searches records from QuickNav with the keyboard and does not store the query or record id",
    async () => {
      const animalId = "a1111111-1111-4111-8111-111111111111";
      fake.respond("GET /rest/v1/animals", () =>
        Response.json([{ id: animalId, name: "MISO", name_en: "Miso", code: "C-001" }]),
      );
      await signInInEnglish("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { level: 1, name: "Task overview" }).waitFor();
      await page.keyboard.press("Control+K");
      const dialog = page.getByRole("dialog");
      await dialog.getByPlaceholder("Search tasks, pages, settings or records…").fill("MISO");
      await dialog.getByText("Records", { exact: true }).waitFor();
      await dialog.getByRole("link", { name: "MISO", exact: true }).waitFor();
      await dialog.getByText("Animal · Miso · #C-001", { exact: true }).waitFor();
      const beforeNavigation = await page.evaluate(() =>
        JSON.stringify(
          Object.entries(localStorage).filter(([key]) => key.includes("quick-nav.recent")),
        ),
      );
      expect(beforeNavigation).not.toContain("MISO");
      expect(beforeNavigation).not.toContain(animalId);
      await page.keyboard.press("Enter");
      await page.waitForURL(new RegExp(`/admin/animals/${animalId}/edit`));
      const afterNavigation = await page.evaluate(() =>
        JSON.stringify(
          Object.entries(localStorage).filter(([key]) => key.includes("quick-nav.recent")),
        ),
      );
      expect(afterNavigation).not.toContain("MISO");
      expect(afterNavigation).not.toContain(animalId);
    },
    TEST_TIMEOUT,
  );

  test(
    "staff record search never queries supporters and registration detail uses a More actions disclosure",
    async () => {
      const caseId = "b1111111-1111-4111-8111-111111111111";
      const supporterId = "b2222222-2222-4222-8222-222222222222";
      fake.respond("GET /rest/v1/adoption_case", () =>
        Response.json([{ id: caseId, applicant_name: "Fixture case" }]),
      );
      fake.respond("GET /rest/v1/supporter", () =>
        Response.json([
          {
            id: supporterId,
            name: "Restricted supporter",
            email: "restricted@example.test",
          },
        ]),
      );
      await signInInEnglish("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { level: 1, name: "Task overview" }).waitFor();
      const beforeSearch = fake.requests.length;
      await page.keyboard.press("Control+K");
      const dialog = page.getByRole("dialog");
      await dialog.getByPlaceholder("Search tasks, pages, settings or records…").fill("Fixture");
      await dialog.getByRole("link", { name: "Fixture case", exact: true }).waitFor();
      expect(await dialog.getByText("Restricted supporter").count()).toBe(0);
      const searchRequests = fake.requests.slice(beforeSearch);
      expect(searchRequests.filter((request) => request === "GET /rest/v1/supporter")).toHaveLength(
        0,
      );
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });

      await page.setViewportSize({ width: 390, height: 850 });
      await page.route("**/api/admin/volunteers/registrations/registration-1", (route) =>
        route.fulfill({
          json: {
            registration: {
              id: "registration-1",
              updatedAt: "2026-12-19T00:00:00.000Z",
              contactName: "Fixture volunteer",
              contactEmail: "fixture@example.test",
              contactPhone: "00000000",
              status: "pending",
              attendanceStatus: "not_marked",
              participantCount: 1,
              registrationType: "individual",
              activity: {
                title: "Fixture activity",
                location: "Fixture venue",
                startsAt: "2026-12-19T00:00:00.000Z",
                endsAt: "2026-12-19T02:00:00.000Z",
                status: "published",
                remainingCapacity: 4,
              },
            },
          },
        }),
      );
      await page.goto(`${APP}/admin/volunteers/registrations/registration-1`);
      await page.getByRole("region", { name: "Next step" }).waitFor();
      await page.getByRole("button", { name: "Approve", exact: true }).waitFor();
      expect(
        await page.getByRole("button", { name: "Add to waitlist", exact: true }).isVisible(),
      ).toBe(false);
      await page.getByText("More actions", { exact: true }).click();
      await page
        .getByRole("button", { name: "Add to waitlist", exact: true })
        .waitFor({ state: "visible" });
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer record search sees supporter records and skips other record tables",
    async () => {
      const supporterId = "c1111111-1111-4111-8111-111111111111";
      const caseId = "c2222222-2222-4222-8222-222222222222";
      fake.respond("GET /rest/v1/supporter", () =>
        Response.json([
          {
            id: supporterId,
            name: "Fixture supporter",
            email: "supporter@example.test",
          },
        ]),
      );
      fake.respond("GET /rest/v1/adoption_case", () =>
        Response.json([{ id: caseId, applicant_name: "Restricted case" }]),
      );
      await signInInEnglish("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { level: 1, name: "Task overview" }).waitFor();
      const beforeSearch = fake.requests.length;
      await page.keyboard.press("Control+K");
      const dialog = page.getByRole("dialog");
      await dialog.getByPlaceholder("Search tasks, pages, settings or records…").fill("Fixture");
      await dialog.getByRole("link", { name: "Fixture supporter", exact: true }).waitFor();
      expect(await dialog.getByText("Restricted case").count()).toBe(0);
      const searchRequests = fake.requests.slice(beforeSearch);
      expect(searchRequests).toContain("GET /rest/v1/supporter");
      for (const path of [
        "/rest/v1/adoption_case",
        "/rest/v1/animals",
        "/rest/v1/content_item",
        "/rest/v1/volunteer_profile",
      ]) {
        expect(
          searchRequests.filter((request) => request === `GET ${path}`),
          path,
        ).toHaveLength(0);
      }
    },
    TEST_TIMEOUT,
  );

  test(
    "content editor keeps Publish primary and places Refresh and Archive in More actions",
    async () => {
      await page.route("**/api/admin/content/content-1?historyPage=1", (route) =>
        route.fulfill({
          json: {
            content: {
              id: "content-1",
              slug: "siu-bak-recovery",
              type: "rescue_story",
              title: "Fixture content record",
              subtitle: null,
              summary: "Fixture summary",
              body: "Fixture body",
              coverMediaId: null,
              coverImageUrl: null,
              status: "draft",
              publishedAt: null,
              ctaLabel: null,
              ctaUrl: null,
              seoTitle: null,
              seoDescription: null,
              ogTitle: null,
              ogDescription: null,
              storyProfile: null,
              latestPublicUpdate: null,
              links: [],
              media: [],
              updates: [],
              socialCopies: [],
              notificationDrafts: [],
              createdAt: "2026-12-19T00:00:00.000Z",
              updatedAt: "2026-12-19T00:00:00.000Z",
              version: 1,
              contentClass: "unreviewed",
              effectiveFrom: null,
              effectiveUntil: null,
              sourceReference: null,
              contentOwner: null,
            },
          },
        }),
      );
      await signInInEnglish("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content/content-1`);
      await page.getByRole("heading", { name: "Fixture content record", exact: true }).waitFor();
      await page.getByRole("button", { name: "Publish", exact: true }).waitFor();
      expect(await page.getByRole("button", { name: "Archive", exact: true }).isVisible()).toBe(
        false,
      );
      expect(await page.getByRole("button", { name: "Refresh", exact: true }).isVisible()).toBe(
        false,
      );
      await page.getByText("More actions", { exact: true }).click();
      await page
        .getByRole("button", { name: "Refresh", exact: true })
        .waitFor({ state: "visible" });
      await page
        .getByRole("button", { name: "Archive", exact: true })
        .waitFor({ state: "visible" });
    },
    TEST_TIMEOUT,
  );
});

describe("setup health and contextual page help", () => {
  const jsonRows = (rows: unknown[]) =>
    Response.json(rows, {
      headers: {
        "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0",
      },
    });

  function configureSetupHealthFixtures() {
    const now = new Date().toISOString();
    const versionId = "11111111-1111-4111-8111-111111111111";
    fake.respond("/rest/v1/rpc/admin_task_overview_v2", async (request) => {
      const args = await request.json();
      expect(["staff", "treasurer", "admin"]).toContain(args.p_role);
      return Response.json(
        [
          "adoption_unassigned",
          "payment_pending",
          "volunteer_pending",
          "followup_overdue",
          "animal_missing_photo",
          "content_drafts",
          "content_expired",
          "media_failed",
          "delivery_attention",
          "sponsorship_proof_pending",
          "sponsorship_followup",
        ].map((key) => ({
          task_key: key,
          item_count: key === "followup_overdue" ? 2 : 0,
          oldest_at: key === "followup_overdue" ? now : null,
          previews: [],
        })),
      );
    });
    fake.respond("/rest/v1/payment_public_config", () =>
      jsonRows([{ id: "22222222-2222-4222-8222-222222222222" }]),
    );
    fake.respond("/rest/v1/coordinator_status", () => jsonRows([{ id: "status-active" }]));
    fake.respond("/rest/v1/volunteer_policy_schedule", () => jsonRows([{ version_id: versionId }]));
    fake.respond("/rest/v1/volunteer_policy_version", () =>
      jsonRows([{ id: versionId, body: { schedule: { generation_days: 0 } } }]),
    );
    fake.respond("/rest/v1/volunteer_runtime_job_run", (request) => {
      const row = {
        status: "complete",
        finished_at: now,
        bucket: now,
        lease_until: null,
        result: null,
      };
      const single = (request.headers.get("accept") ?? "").includes("object+json");
      return single ? Response.json(row) : jsonRows([row]);
    });
  }

  for (const role of ["admin", "staff", "treasurer"] as const) {
    test(
      `${role} sees role-scoped Setup Health checks and only permitted setup shortcuts`,
      async () => {
        const english = role !== "admin";
        await page.addInitScript(
          (language) => localStorage.setItem("hkscda-admin-language", language),
          english ? "en" : "zh",
        );
        await page.setViewportSize({ width: english ? 390 : 1280, height: 844 });
        configureSetupHealthFixtures();
        const healthRequests: string[] = [];
        page.on("request", (request) => {
          if (new URL(request.url()).pathname === "/api/admin/setup-health") {
            healthRequests.push(request.method());
          }
        });

        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin/setup`);
        await page
          .getByRole("heading", { level: 1, name: english ? "Setup and checks" : "設定與檢查" })
          .waitFor();
        await page
          .getByRole("heading", { name: english ? "Check summary" : "檢查摘要", exact: true })
          .waitFor();
        await page
          .getByRole("heading", { name: english ? "Needs attention" : "需要處理", exact: true })
          .waitFor();
        expect(healthRequests).toEqual(["GET"]);

        const healthySummary = page
          .locator("summary")
          .filter({ hasText: english ? /healthy check/ : /項檢查正常/ });
        const settingsSummary = page
          .locator("summary")
          .filter({ hasText: english ? /All settings/ : /所有設定/ });
        expect(
          await page
            .getByRole("link", { name: /Payment method settings|付款方式設定/ })
            .isVisible(),
        ).toBe(false);

        if (role === "admin") {
          let text = await page.locator("body").innerText();
          for (const label of [
            "逾期待跟進",
            "需要注意",
            "自動產生義工更次",
            "已關閉",
            "只會讀取狀態",
          ]) {
            expect(text, label).toContain(label);
          }
          expect(text).not.toContain("公開付款方式");
          await healthySummary.click();
          await page.getByText("公開付款方式", { exact: true }).waitFor();
          text = await page.locator("body").innerText();
          expect(text).toContain("公開付款方式");
          expect(await page.getByRole("link", { name: /義工政策設定/ }).isVisible()).toBe(false);
          await settingsSummary.click();
          await page.getByRole("link", { name: /義工政策設定/ }).waitFor();
          await page.getByRole("link", { name: /權限管理/ }).waitFor();
          expect(await page.getByRole("link", { name: /義工政策設定/ }).count()).toBe(1);
          expect(await page.getByRole("link", { name: /權限管理/ }).count()).toBe(1);
          await page.getByLabel("搜尋設定", { exact: true }).fill("付款方式設定");
          await page.getByText("顯示 1 個設定", { exact: true }).waitFor();
          await page.getByRole("link", { name: /付款方式設定/ }).waitFor();
        } else if (role === "staff") {
          let text = await page.locator("body").innerText();
          expect(text).toContain("Overdue follow-ups");
          expect(text).not.toContain("Public payment methods");
          expect(text).not.toContain("Adoption workflow statuses");
          expect(text).not.toContain("Automatic volunteer shift generation");
          await healthySummary.click();
          await page.getByText("Public payment methods", { exact: true }).waitFor();
          await page.getByText("Volunteer background job", { exact: true }).waitFor();
          text = await page.locator("body").innerText();
          expect(text).not.toContain("Adoption workflow statuses");
          expect(text).not.toContain("Automatic volunteer shift generation");
          await settingsSummary.click();
          await page.getByRole("link", { name: /Payment method settings/ }).waitFor();
          await page.getByRole("link", { name: /^FAQ/ }).waitFor();
          expect(await page.getByRole("link", { name: /Access management/ }).count()).toBe(0);
          expect(await page.getByRole("link", { name: /Volunteer policy settings/ }).count()).toBe(
            0,
          );
          const widths = await page.evaluate(() => ({
            document: document.documentElement.scrollWidth,
            viewport: window.innerWidth,
          }));
          expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
        } else {
          let text = await page.locator("body").innerText();
          expect(text).toContain("Nothing needs attention right now");
          expect(text).not.toContain("Payments to reconcile");
          expect(text).not.toContain("Public payment methods");
          expect(text).not.toContain("Overdue follow-ups");
          expect(text).not.toContain("Adoption workflow statuses");
          expect(text).not.toContain("Volunteer background job");
          await healthySummary.click();
          await page.getByText("Payments to reconcile", { exact: true }).waitFor();
          await page.getByText("Public payment methods", { exact: true }).waitFor();
          text = await page.locator("body").innerText();
          expect(text).not.toContain("Overdue follow-ups");
          expect(text).not.toContain("Adoption workflow statuses");
          expect(text).not.toContain("Volunteer background job");
          await settingsSummary.click();
          await page.getByRole("link", { name: /Payment method settings/ }).waitFor();
          expect(await page.getByRole("link", { name: /^FAQ/ }).count()).toBe(0);
          expect(await page.getByRole("link", { name: /Access management/ }).count()).toBe(0);
          const widths = await page.evaluate(() => ({
            document: document.documentElement.scrollWidth,
            viewport: window.innerWidth,
          }));
          expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
        }
        expect(consoleErrors).toEqual([]);
      },
      TEST_TIMEOUT,
    );
  }

  test(
    "page help opens with the keyboard, closes with Escape and returns focus",
    async () => {
      configureSetupHealthFixtures();
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/setup`);
      await page.getByRole("heading", { level: 1, name: "設定與檢查" }).waitFor();
      const trigger = page.getByText("頁面說明", { exact: true });
      await trigger.focus();
      await page.keyboard.press("Enter");
      const panelTitle = page.getByText("如何使用此頁", { exact: true });
      await panelTitle.waitFor({ state: "visible" });
      expect(await page.locator("body").innerText()).toContain("查看唯讀健康檢查");
      await page.keyboard.press("Escape");
      await panelTitle.waitFor({ state: "hidden" });
      expect(await trigger.evaluate((element) => document.activeElement === element)).toBe(true);
    },
    TEST_TIMEOUT,
  );
});

describe("catch-up since last visit", () => {
  const NOW_ISO = new Date().toISOString();
  const OLD_ISO = new Date(Date.now() - 60_000).toISOString();
  const VERSION_ID = "11111111-1111-4111-8111-111111111111";

  const jsonRows = (rows: unknown[]) =>
    Response.json(rows, {
      headers: {
        "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0",
      },
    });

  type CursorRow = {
    auth_user_id: string;
    role: string;
    last_caught_up_at: string;
    health_snapshot: Record<string, string>;
    updated_at: string;
  };

  function configureCatchUpFixture(input: {
    role: "admin" | "staff" | "treasurer";
    counts?: Partial<
      Record<
        | "adoption_case"
        | "adoption_followup"
        | "payment"
        | "sponsorship_payment_proof"
        | "content_item"
        | "volunteer_registration"
        | "audit_log",
        number
      >
    >;
    cursor?: CursorRow | null;
  }) {
    let cursorRow: CursorRow | null = input.cursor ?? null;
    const cursorWrites: CursorRow[] = [];
    const counts = input.counts ?? {};

    fake.respond("/rest/v1/rpc/admin_task_overview_v2", async (request) => {
      const args = await request.json();
      expect(["staff", "treasurer", "admin"]).toContain(args.p_role);
      return Response.json(
        [
          "adoption_unassigned",
          "payment_pending",
          "volunteer_pending",
          "followup_overdue",
          "animal_missing_photo",
          "content_drafts",
          "content_expired",
          "media_failed",
          "delivery_attention",
          "sponsorship_proof_pending",
          "sponsorship_followup",
        ].map((key) => ({ task_key: key, item_count: 0, oldest_at: null, previews: [] })),
      );
    });
    fake.respond("/rest/v1/rpc/admin_waiting_on_me", async (request) => {
      const args = await request.json();
      const account = Object.values(ACCOUNTS).find((entry) => entry.id === args.p_actor);
      return Response.json({
        role: account?.role ?? input.role,
        count: 0,
        items: [],
      });
    });
    fake.respond("/rest/v1/rpc/admin_my_activity", () =>
      Response.json({ items: [], completedToday: [] }),
    );
    fake.respond("/rest/v1/payment_public_config", () =>
      jsonRows([{ id: "22222222-2222-4222-8222-222222222222" }]),
    );
    fake.respond("/rest/v1/coordinator_status", () => jsonRows([{ id: "status-active" }]));
    fake.respond("/rest/v1/volunteer_policy_schedule", () =>
      jsonRows([{ version_id: VERSION_ID }]),
    );
    fake.respond("/rest/v1/volunteer_policy_version", () =>
      jsonRows([{ id: VERSION_ID, body: { schedule: { generation_days: 0 } } }]),
    );
    fake.respond("/rest/v1/volunteer_runtime_job_run", (request) => {
      const row = {
        status: "complete",
        finished_at: NOW_ISO,
        bucket: NOW_ISO,
        lease_until: null,
        result: null,
      };
      const single = (request.headers.get("accept") ?? "").includes("object+json");
      return single ? Response.json(row) : jsonRows([row]);
    });
    fake.respond("/rest/v1/admin_catchup_state", async (request) => {
      if (request.method === "POST" || request.method === "PATCH" || request.method === "PUT") {
        const raw = await request.json();
        const next = (Array.isArray(raw) ? raw[0] : raw) as CursorRow;
        cursorRow = { ...(cursorRow ?? {}), ...next };
        cursorWrites.push(cursorRow);
        return Response.json([cursorRow], {
          status: 201,
          headers: { "content-range": "0-0/1" },
        });
      }
      return jsonRows(cursorRow ? [cursorRow] : []);
    });
    for (const path of [
      "/rest/v1/adoption_case",
      "/rest/v1/adoption_followup",
      "/rest/v1/payment",
      "/rest/v1/sponsorship_payment_proof",
      "/rest/v1/content_item",
      "/rest/v1/volunteer_registration",
      "/rest/v1/audit_log",
    ]) {
      const key = path.slice("/rest/v1/".length) as keyof typeof counts;
      fake.respond(path, (request) => {
        const count = counts[key] ?? 0;
        return new Response(request.method === "HEAD" ? null : "[]", {
          status: 200,
          headers: {
            "content-type": "application/json",
            "content-range": count > 0 ? `0-0/${count}` : "*/0",
          },
        });
      });
    }
    return { cursorWrites, getCursor: () => cursorRow };
  }

  function readyCursor(
    role: "admin" | "staff" | "treasurer",
    healthSnapshot: Record<string, string> = { payment_methods: "attention" },
  ): CursorRow {
    return {
      auth_user_id: ACCOUNTS[role]!.id,
      role,
      last_caught_up_at: OLD_ISO,
      health_snapshot: healthSnapshot,
      updated_at: OLD_ISO,
    };
  }

  test(
    "admin first visit marks a baseline with the keyboard and then shows caught up",
    async () => {
      const fixture = configureCatchUpFixture({ role: "admin" });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("heading", { level: 2, name: "自上次查看以來" }).waitFor();
      const mark = page.getByRole("button", { name: "標記為已查看", exact: true });
      await mark.waitFor();
      expect(await page.locator("body").innerText()).toContain("尚未有查看基準");
      await mark.focus();
      await page.keyboard.press("Enter");
      await page.getByText("已追上所有新變更。", { exact: true }).waitFor();
      expect(fixture.cursorWrites).toHaveLength(1);
      const written = fixture.cursorWrites[0]!;
      expect(written.role).toBe("admin");
      expect(written.health_snapshot.payment_methods).toBe("ok");
      expect(written.health_snapshot.volunteer_generation).toBe("info:0");
      expect(written.health_snapshot.adoption_statuses).toBe("ok");
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "admin sees all catch-up groups and one setup-health state change",
    async () => {
      configureCatchUpFixture({
        role: "admin",
        cursor: readyCursor("admin"),
        counts: {
          adoption_case: 2,
          adoption_followup: 1,
          payment: 1,
          sponsorship_payment_proof: 1,
          content_item: 1,
          volunteer_registration: 1,
          audit_log: 3,
        },
      });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("heading", { level: 2, name: "自上次查看以來" }).waitFor();
      await page.getByRole("link", { name: "開啟：你負責的領養個案" }).waitFor();
      const text = await page.locator("body").innerText();
      for (const label of [
        "你負責的領養個案",
        "2 個個案有新變更",
        "新逾期的跟進工作",
        "1 項跟進工作新逾期",
        "新待對帳付款",
        "1 筆付款新進入待對帳",
        "新助養付款憑證",
        "1 份憑證新進入待核實",
        "新到期內容",
        "1 項內容剛到期",
        "新義工報名",
        "1 份報名新進入待審批",
        "你完成的操作",
        "完成 3 項操作紀錄",
        "設定健康檢查有變更",
        "1 項設定檢查狀態有變更",
      ]) {
        expect(text, label).toContain(label);
      }
      expect(
        await page.getByRole("link", { name: "開啟：你負責的領養個案" }).getAttribute("href"),
      ).toBe("/admin/applications?owner=mine");
      expect(await page.getByRole("link", { name: "開啟：新到期內容" }).getAttribute("href")).toBe(
        "/admin/content?quality=expired&backlog=content",
      );
      expect(
        await page.getByRole("link", { name: "開啟：設定健康檢查有變更" }).getAttribute("href"),
      ).toBe("/admin/setup");
      expect(
        await page.getByRole("button", { name: "標記為已查看", exact: true }).isDisabled(),
      ).toBe(false);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "staff sees only staff catch-up groups on a narrow viewport",
    async () => {
      configureCatchUpFixture({
        role: "staff",
        cursor: readyCursor("staff", { volunteer_job: "attention" }),
        counts: {
          adoption_case: 1,
          adoption_followup: 2,
          volunteer_registration: 3,
          audit_log: 4,
          payment: 9,
          content_item: 9,
        },
      });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("heading", { level: 2, name: "Since your last visit" }).waitFor();
      await page.getByText("Your assigned adoption cases", { exact: true }).waitFor();
      const text = await page.locator("body").innerText();
      for (const label of [
        "Your assigned adoption cases",
        "1 assigned case changed",
        "Newly overdue follow-ups",
        "2 follow-ups became overdue",
        "New volunteer signups",
        "3 volunteer signups newly need review",
        "Your completed actions",
        "4 recorded actions completed",
        "Setup Health checks changed",
        "1 setup check changed state",
      ]) {
        expect(text, label).toContain(label);
      }
      expect(text).not.toContain("New payments to reconcile");
      expect(text).not.toContain("New sponsorship proofs");
      expect(text).not.toContain("Newly expired content");
      expect(fake.requests.filter((entry) => entry === "HEAD /rest/v1/payment")).toHaveLength(0);
      expect(fake.requests.filter((entry) => entry === "HEAD /rest/v1/content_item")).toHaveLength(
        0,
      );
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer sees only finance catch-up groups on a narrow viewport",
    async () => {
      configureCatchUpFixture({
        role: "treasurer",
        cursor: readyCursor("treasurer"),
        counts: {
          payment: 2,
          sponsorship_payment_proof: 3,
          audit_log: 4,
          adoption_case: 9,
          content_item: 9,
          volunteer_registration: 9,
        },
      });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("heading", { level: 2, name: "Since your last visit" }).waitFor();
      await page.getByText("New payments to reconcile", { exact: true }).waitFor();
      const text = await page.locator("body").innerText();
      for (const label of [
        "New payments to reconcile",
        "2 payments newly need review",
        "New sponsorship proofs",
        "3 proofs newly need review",
        "Your completed actions",
        "4 recorded actions completed",
        "Setup Health checks changed",
        "1 setup check changed state",
      ]) {
        expect(text, label).toContain(label);
      }
      expect(text).not.toContain("Your assigned adoption cases");
      expect(text).not.toContain("Newly overdue follow-ups");
      expect(text).not.toContain("New volunteer signups");
      expect(text).not.toContain("Newly expired content");
      expect(fake.requests.filter((entry) => entry === "HEAD /rest/v1/adoption_case")).toHaveLength(
        0,
      );
      expect(fake.requests.filter((entry) => entry === "HEAD /rest/v1/content_item")).toHaveLength(
        0,
      );
      expect(
        fake.requests.filter((entry) => entry === "HEAD /rest/v1/volunteer_registration"),
      ).toHaveLength(0);
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "partial failure keeps available catch-up groups and disables marking caught up",
    async () => {
      const fixture = configureCatchUpFixture({
        role: "admin",
        cursor: readyCursor("admin"),
        counts: { adoption_followup: 1, content_item: 4 },
      });
      fake.respond("/rest/v1/content_item", () =>
        Response.json({ message: "temporarily unavailable", code: "XX000" }, { status: 500 }),
      );
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/tasks`);
      await page.getByRole("heading", { level: 2, name: "自上次查看以來" }).waitFor();
      await page.getByText("新逾期的跟進工作", { exact: true }).waitFor();
      const text = await page.locator("body").innerText();
      expect(text).toContain("新逾期的跟進工作");
      expect(text).toContain("新到期內容");
      expect(text).toContain("無法檢查");
      expect(text).toContain("部分摘要暫時無法讀取；請重試後再標記為已查看。");
      const mark = page.getByRole("button", { name: "標記為已查看", exact: true });
      await mark.waitFor();
      expect(await mark.isDisabled()).toBe(true);
      expect(fixture.cursorWrites).toHaveLength(0);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("sprint 15 focused today and safe defer", () => {
  const NOW = new Date();
  const NOW_ISO = NOW.toISOString();
  const CASE_ID = "44444444-4444-4444-8444-444444444441";
  const ITEM_MAIN = "55555555-5555-4555-8555-555555555551";
  const ITEM_HIGH = "55555555-5555-4555-8555-555555555552";
  const ITEM_URGENT = "55555555-5555-4555-8555-555555555553";
  const ITEM_RETURNED = "55555555-5555-4555-8555-555555555554";

  type FixtureRole = "admin" | "staff" | "treasurer";
  type DeferralWrite = {
    p_actor?: unknown;
    p_item?: unknown;
    p_until?: unknown;
    p_reason?: unknown;
  };

  function jsonRows(rows: unknown[]) {
    return Response.json(rows, {
      headers: {
        "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0",
      },
    });
  }

  function configureSprint15Fixture(options: {
    role: FixtureRole;
    returnedNotice?: boolean;
    seedDeferred?: boolean;
  }) {
    const account = ACCOUNTS[options.role]!;
    const writes: DeferralWrite[] = [];
    const deferrals = new Map<string, { until: string; reason: string }>();
    let returnedRemaining = options.returnedNotice === true;
    if (options.seedDeferred) {
      deferrals.set(ITEM_MAIN, {
        until: new Date(NOW.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString(),
        reason: "Seeded reminder",
      });
    }

    const allItems = [
      {
        id: ITEM_MAIN,
        caseId: CASE_ID,
        title: "Home check reminder",
        dueAt: null as string | null,
        priority: "normal" as const,
        deferrable: true,
      },
      {
        id: ITEM_HIGH,
        caseId: CASE_ID,
        title: "Priority follow-up",
        dueAt: null as string | null,
        priority: "high" as const,
        deferrable: false,
      },
      {
        id: ITEM_URGENT,
        caseId: CASE_ID,
        title: "Urgent call",
        dueAt: new Date(NOW.getTime() + 2 * 60 * 60 * 1000).toISOString(),
        priority: "urgent" as const,
        deferrable: false,
      },
    ];

    const owners = [
      {
        ownerId: account.id,
        email: account.email,
        role: options.role,
        accountState: "active",
        count: 1,
        overdueCount: options.role === "treasurer" ? null : 0,
        oldestAt: NOW_ISO,
      },
    ];
    const domains: Array<Record<string, unknown>> = [];
    if (options.role === "admin" || options.role === "staff") {
      domains.push({
        domain: "adoption",
        handoffAllowed: options.role === "admin",
        totalOpenCount: 5,
        unassignedCount: 0,
        overdueCount: 0,
        inactiveAssignedCount: 0,
        oldestOpenAt: NOW_ISO,
        oldestUnassignedAt: null,
        oldestOverdueDueAt: null,
        oldestInactiveAt: null,
        owners,
      });
    }
    if (options.role === "admin" || options.role === "treasurer") {
      domains.push({
        domain: "supporter",
        handoffAllowed: true,
        totalCount: 2504,
        unassignedCount: 2504,
        inactiveAssignedCount: 0,
        oldestUnassignedAt: NOW_ISO,
        oldestInactiveAt: null,
        owners: [],
      });
    }
    domains.push({
      domain: "sponsorship",
      handoffAllowed: options.role !== "treasurer",
      totalOpenCount: 1,
      unassignedCount: 0,
      inactiveAssignedCount: 0,
      oldestOpenAt: NOW_ISO,
      oldestUnassignedAt: null,
      oldestInactiveAt: null,
      owners: options.role === "treasurer" ? [] : owners,
    });

    fake.respond("/rest/v1/rpc/admin_task_overview_v2", () =>
      Response.json(
        [
          "adoption_unassigned",
          "payment_pending",
          "volunteer_pending",
          "followup_overdue",
          "animal_missing_photo",
          "content_drafts",
          "content_expired",
          "media_failed",
          "delivery_attention",
          "sponsorship_proof_pending",
          "sponsorship_followup",
        ].map((key) => ({ task_key: key, item_count: 0, oldest_at: null, previews: [] })),
      ),
    );
    fake.respond("/rest/v1/rpc/admin_waiting_on_me", () =>
      Response.json({ role: options.role, count: 0, items: [] }),
    );
    fake.respond("/rest/v1/rpc/admin_my_activity", () =>
      Response.json({
        items: [
          {
            id: "audit-1",
            action: "adoption_case.status_change",
            entity: "adoption_case",
            entityId: CASE_ID,
            occurredAt: NOW_ISO,
            caseId: CASE_ID,
          },
          {
            id: "audit-2",
            action: "payment.reconcile",
            entity: "payment",
            entityId: "66666666-6666-4666-8666-666666666661",
            occurredAt: NOW_ISO,
            caseId: null,
          },
        ],
        completedToday: [
          { action: "adoption_case.status_change", count: 2 },
          { action: "payment.reconcile", count: 1 },
        ],
      }),
    );
    fake.respond("/rest/v1/rpc/admin_team_coverage", () =>
      Response.json({ generatedAt: NOW_ISO, domains }),
    );
    fake.respond("/rest/v1/coordinator_status", () => jsonRows([{ id: "followup-open" }]));
    fake.respond("/rest/v1/adoption_followup", (request) =>
      request.method === "GET"
        ? jsonRows([
            {
              id: ITEM_URGENT,
              adoption_case_id: CASE_ID,
              title: "Urgent call",
              due_at: new Date(NOW.getTime() + 2 * 60 * 60 * 1000).toISOString(),
              priority: "urgent",
            },
          ])
        : jsonRows([]),
    );
    fake.respond("/rest/v1/rpc/admin_personal_assigned_followups", async (request) => {
      const args = (await request.json()) as { p_actor?: string };
      if (args.p_actor !== account.id) {
        return Response.json({ message: "denied", code: "42501" }, { status: 403 });
      }
      const active = allItems.filter((item) => !deferrals.has(item.id));
      const deferred = allItems
        .filter((item) => deferrals.has(item.id))
        .map((item) => ({
          ...item,
          deferredUntil: deferrals.get(item.id)!.until,
        }));
      const returned = returnedRemaining
        ? [
            {
              id: ITEM_RETURNED,
              caseId: null,
              title: null,
              dueAt: null,
              priority: null,
              deferredUntil: new Date(NOW.getTime() + 2 * 24 * 60 * 60 * 1000).toISOString(),
              returnedAt: NOW_ISO,
              returnReason: "reassigned",
            },
          ]
        : [];
      return Response.json({
        activeCount: active.length,
        activeItems: active,
        deferredCount: deferred.length,
        deferredItems: deferred,
        returnedCount: returned.length,
        returnedItems: returned,
      });
    });
    fake.respond("/rest/v1/rpc/set_admin_work_deferral", async (request) => {
      const args = (await request.json()) as DeferralWrite;
      writes.push(args);
      if (args.p_actor !== account.id) {
        return Response.json({ message: "denied", code: "42501" }, { status: 403 });
      }
      const item = String(args.p_item ?? "");
      if (args.p_until === null || args.p_until === undefined) {
        const cleared = deferrals.delete(item) || (item === ITEM_RETURNED && returnedRemaining);
        if (item === ITEM_RETURNED) returnedRemaining = false;
        return Response.json({ itemId: item, deferred: false, cleared });
      }
      deferrals.set(item, {
        until: String(args.p_until),
        reason: String(args.p_reason ?? ""),
      });
      return Response.json({
        itemId: item,
        deferred: true,
        deferredUntil: args.p_until,
      });
    });
    return { writes, account };
  }

  function useLanguage(language: "en" | "zh") {
    return page.addInitScript((value: string) => {
      localStorage.setItem("hkscda-admin-language", value);
    }, language);
  }

  async function assertNoHorizontalOverflow() {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  }

  test(
    "admin previews focused Today in Chinese and safely defers then restores a reminder",
    async () => {
      const fixture = configureSprint15Fixture({ role: "admin" });
      await useLanguage("zh");
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "下一步", exact: true }).waitFor();

      // 15A: one urgent item, collapsed clear coverage and one activity disclosure.
      const myWork = page.locator("section[aria-labelledby='my-work-heading']");
      await myWork.getByRole("heading", { name: "我的工作", exact: true }).waitFor();
      expect(await myWork.getByText("Urgent call", { exact: true }).count()).toBe(0);
      expect(await page.getByText("Urgent call", { exact: true }).count()).toBe(2);
      const coverageSummary = page.getByText("團隊覆蓋沒有缺口", { exact: true });
      await coverageSummary.waitFor();
      const firstQueueLink = page
        .getByRole("link", { name: "開啟 admin@e2e.test 的隊列", exact: true })
        .first();
      expect(await firstQueueLink.isVisible()).toBe(false);
      await coverageSummary.click();
      await firstQueueLink.waitFor({ state: "visible" });
      const todayActivity = page.locator("#recent-activity");
      expect(await todayActivity.count()).toBe(1);
      await page.getByRole("heading", { name: "今日活動", exact: true }).waitFor();
      const activitySummary = page.getByText("近期活動（2）", { exact: true });
      await activitySummary.waitFor();
      await activitySummary.click();
      await page.getByText("更新個案階段", { exact: true }).waitFor();

      // 15B: keyboard opens the dialog, Escape returns focus, then submit and restore.
      const trigger = page.getByRole("button", {
        name: "延後提醒：Home check reminder",
        exact: true,
      });
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "延後今日提醒", exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await page
        .getByRole("heading", { name: "延後今日提醒", exact: true })
        .waitFor({ state: "hidden" });
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") === "延後提醒：Home check reminder",
      );
      expect(await trigger.evaluate((element) => document.activeElement === element)).toBe(true);

      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("延後原因（必填）").fill("等候領養者回覆");
      await dialog.getByRole("button", { name: "延後提醒", exact: true }).click();
      const completion = page.getByRole("region", { name: "完成結果" });
      await completion.waitFor();
      await completion.getByText(/已延後提醒至/).waitFor();
      await trigger.waitFor({ state: "detached" });
      expect(
        await page
          .getByRole("button", { name: "延後提醒：Home check reminder", exact: true })
          .count(),
      ).toBe(0);
      const deferredSummary = page.getByText("已延後的提醒（1）", { exact: true });
      await deferredSummary.waitFor();
      await deferredSummary.click();
      await page
        .locator("details")
        .filter({ hasText: "已延後的提醒（1）" })
        .getByRole("button", { name: "立即恢復", exact: true })
        .click();
      await completion.getByText(/已恢復「Home check reminder」的提醒/).waitFor();
      await trigger.waitFor();
      await completion.getByRole("button", { name: "返回今日" }).click();
      await page.locator("#my-work-heading:focus").waitFor();

      expect(fixture.writes).toHaveLength(2);
      expect(fixture.writes[0]?.p_actor).toBe(fixture.account.id);
      expect(fixture.writes[0]?.p_reason).toBe("等候領養者回覆");
      expect(String(fixture.writes[0]?.p_until)).toContain("T09:00:00+08:00");
      expect(fixture.writes[1]?.p_until).toBe(null);
    },
    TEST_TIMEOUT,
  );

  test(
    "admin sees returned reminders once and dismisses them at 390 px in English",
    async () => {
      const fixture = configureSprint15Fixture({
        role: "admin",
        returnedNotice: true,
        seedDeferred: true,
      });
      await useLanguage("en");
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "Next step", exact: true }).waitFor();
      await page.getByRole("heading", { name: "Team coverage clear", exact: true }).waitFor();
      await page.getByRole("heading", { name: "Today's activity", exact: true }).waitFor();
      const notice = page.getByText("A deferred reminder returned: the follow-up was reassigned", {
        exact: true,
      });
      await notice.waitFor();
      await assertNoHorizontalOverflow();

      await page.getByRole("button", { name: "Dismiss", exact: true }).click();
      await notice.waitFor({ state: "hidden" });
      expect(fixture.writes[0]?.p_until).toBe(null);
      await assertNoHorizontalOverflow();
    },
    TEST_TIMEOUT,
  );

  test(
    "staff defers and restores their own follow-up using the keyboard in Chinese",
    async () => {
      const fixture = configureSprint15Fixture({ role: "staff" });
      await useLanguage("zh");
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      const trigger = page.getByRole("button", {
        name: "延後提醒：Home check reminder",
        exact: true,
      });
      await trigger.waitFor();
      expect(
        await page
          .getByRole("button", { name: "延後提醒：Priority follow-up", exact: true })
          .count(),
      ).toBe(0);
      await trigger.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "1 日後", exact: true }).click();
      await dialog.getByLabel("延後原因（必填）").fill("等候回覆");
      await dialog.getByRole("button", { name: "延後提醒", exact: true }).click();
      const completion = page.getByRole("region", { name: "完成結果" });
      await completion.waitFor();
      await completion.getByRole("button", { name: "立即恢復", exact: true }).click();
      await completion.getByText(/已恢復「Home check reminder」的提醒/).waitFor();
      await trigger.waitFor();
      expect(fixture.writes).toHaveLength(2);
    },
    TEST_TIMEOUT,
  );

  test(
    "a partial Today refresh can recover without resetting unrelated disclosures",
    async () => {
      configureSprint15Fixture({ role: "staff" });
      await useLanguage("en");
      await page.setViewportSize({ width: 390, height: 844 });
      let partial = true;
      await page.route("**/api/admin/task-overview", async (route) => {
        const response = await route.fetch();
        if (!partial) return route.fulfill({ response });
        const data = await response.json();
        data.personal.myCases = { state: "unavailable" };
        await route.fulfill({ response, json: data });
      });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByText("Could not load your assigned cases.").waitFor();
      await page.getByText("Home check reminder", { exact: true }).first().waitFor();
      const activity = page.locator("#recent-activity details");
      await activity.locator("summary").click();
      partial = false;
      await page.getByRole("button", { name: "Retry loading Today" }).click();
      await page.getByText("Could not load your assigned cases.").waitFor({ state: "hidden" });
      expect(await activity.evaluate((element) => element.hasAttribute("open"))).toBe(true);
      await assertNoHorizontalOverflow();
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "an initial Today outage keeps quick actions and coverage available",
    async () => {
      configureSprint15Fixture({ role: "staff" });
      await useLanguage("en");
      await page.setViewportSize({ width: 390, height: 844 });
      let unavailable = true;
      await page.route("**/api/admin/task-overview", (route) =>
        unavailable
          ? route.fulfill({ status: 503, json: { message: "Unavailable" } })
          : route.continue(),
      );
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      const failure = page.getByRole("alert").filter({ hasText: "Could not load" });
      await failure.waitFor();
      await page.getByRole("navigation", { name: "Quick actions" }).waitFor();
      const coverage = page.getByRole("heading", { name: "Team coverage clear", exact: true });
      await coverage.waitFor();
      await coverage.click();
      const ownerQueue = page.getByRole("link", { name: "Open staff@e2e.test's queue" }).first();
      await ownerQueue.waitFor();
      expect(await page.getByRole("heading", { name: "My work", exact: true }).count()).toBe(0);
      unavailable = false;
      await failure.getByRole("button", { name: "Retry", exact: true }).click();
      await page.getByRole("heading", { name: "My work", exact: true }).waitFor();
      expect(await ownerQueue.isVisible()).toBe(true);
      await assertNoHorizontalOverflow();
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "staff sees focused Today at 390 px in English with keyboard focus return",
    async () => {
      configureSprint15Fixture({ role: "staff" });
      await useLanguage("en");
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "Next step", exact: true }).waitFor();
      await page.getByRole("heading", { name: "My work", exact: true }).waitFor();
      await page.getByRole("heading", { name: "Team coverage clear", exact: true }).waitFor();
      const trigger = page.getByRole("button", {
        name: "Defer reminder: Home check reminder",
        exact: true,
      });
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Defer this reminder", exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await page
        .getByRole("heading", { name: "Defer this reminder", exact: true })
        .waitFor({ state: "hidden" });
      expect(await trigger.evaluate((element) => document.activeElement === element)).toBe(true);
      await assertNoHorizontalOverflow();
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer sees role work without adoption deferral controls in Chinese",
    async () => {
      configureSprint15Fixture({ role: "treasurer" });
      await useLanguage("zh");
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "下一步", exact: true }).waitFor();
      await page.getByRole("heading", { name: "團隊覆蓋沒有缺口", exact: true }).waitFor();
      await page.getByRole("heading", { name: "今日活動", exact: true }).waitFor();
      expect(await page.getByRole("heading", { name: "我的工作", exact: true }).count()).toBe(0);
      expect(await page.getByRole("button", { name: /延後提醒/ }).count()).toBe(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer sees the simplified dashboard at 390 px in English",
    async () => {
      configureSprint15Fixture({ role: "treasurer" });
      await useLanguage("en");
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.getByRole("heading", { name: "Next step", exact: true }).waitFor();
      await page.getByRole("heading", { name: "Team coverage clear", exact: true }).waitFor();
      await page.getByRole("heading", { name: "Today's activity", exact: true }).waitFor();
      expect(await page.getByRole("heading", { name: "My work", exact: true }).count()).toBe(0);
      expect(await page.getByRole("button", { name: /Defer reminder/ }).count()).toBe(0);
      await assertNoHorizontalOverflow();
    },
    TEST_TIMEOUT,
  );
});

describe("sprint 11 onboarding, role access and setup history", () => {
  function userRow(id: string, authUserId: string, email: string, role: string) {
    const stamp = "2026-12-01T00:00:00.000Z";
    return {
      id,
      authUserId,
      email,
      role,
      status: "active",
      invitedAt: stamp,
      inviteSentAt: null,
      inviteAcceptedAt: stamp,
      lastInvitedBy: null,
      createdAt: stamp,
      updatedAt: stamp,
    };
  }

  function configureNewAccount(role: "admin" | "staff" | "treasurer") {
    const account = ACCOUNTS[role]!;
    const recent = new Date().toISOString();
    const matches = (filter: string | null, id: string) => {
      if (!filter) return true;
      if (filter.startsWith("eq.")) return filter.slice(3).replace(/^"|"$/g, "") === id;
      if (filter.startsWith("in.(") && filter.endsWith(")")) {
        return filter
          .slice(4, -1)
          .split(",")
          .map((value) => value.trim().replace(/^"|"$/g, ""))
          .includes(id);
      }
      return true;
    };
    fake.respond("/rest/v1/admin_user", (request) => {
      const url = new URL(request.url);
      if (
        !matches(url.searchParams.get("auth_user_id"), account.id) ||
        !matches(url.searchParams.get("id"), account.id)
      ) {
        return Response.json([]);
      }
      return Response.json([
        {
          id: account.id,
          auth_user_id: account.id,
          email: account.email,
          role: account.role,
          status: account.status,
          invited_at: recent,
          invite_sent_at: null,
          invite_accepted_at: null,
          last_invited_by: null,
          created_at: recent,
          updated_at: recent,
        },
      ]);
    });
  }

  test(
    "new admin completes QuickNav and destination steps, then dismisses and reopens from Setup",
    async () => {
      configureNewAccount("admin");
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "zh"));
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      const card = page.locator("#admin-start-here");
      await card.getByRole("heading", { level: 2, name: "管理員開始指南" }).waitFor();
      expect(await card.innerText()).toContain("已完成 0 / 7 步");
      expect(await card.innerText()).toContain("試用快速前往");

      await card.getByRole("button", { name: "開啟快速前往", exact: true }).click();
      await page.locator("#admin-quick-nav-dialog").waitFor();
      await page.keyboard.press("Escape");
      await page.locator("#admin-quick-nav-dialog").waitFor({ state: "detached" });
      await card.getByText("已完成 1 / 7 步", { exact: true }).waitFor();

      await card.getByRole("link", { name: "開啟", exact: true }).click();
      await page.waitForURL(/\/admin\/setup/);
      await page.getByText("已完成 2 / 7 步", { exact: true }).waitFor();

      await page.goto(`${APP}/admin/tasks`);
      await card.getByRole("heading", { level: 2, name: "管理員開始指南" }).waitFor();
      expect(await card.innerText()).toContain("已完成 2 / 7 步");
      await card.getByRole("button", { name: "關閉指南", exact: true }).click();
      await page.locator("#admin-start-here").waitFor({ state: "detached" });

      await page.goto(`${APP}/admin/setup`);
      await page.getByRole("button", { name: "在待辦總覽開啟", exact: true }).click();
      await page.waitForURL(/\/admin\/tasks/);
      await page
        .locator("#admin-start-here")
        .getByRole("heading", { level: 2, name: "管理員開始指南" })
        .waitFor();
      expect(await page.locator("#admin-start-here").innerText()).toContain("已完成 2 / 7 步");
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  for (const role of ["staff", "treasurer"] as const) {
    test(
      `${role} sees only the role-scoped Start Here guide and completes QuickNav on a narrow viewport`,
      async () => {
        const label = role === "staff" ? "Staff" : "Treasurer";
        const total = role === "staff" ? 5 : 6;
        configureNewAccount(role);
        await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
        await page.setViewportSize({ width: 390, height: 844 });
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        const card = page.locator("#admin-start-here");
        await card.getByRole("heading", { level: 2, name: `${label} Start Here` }).waitFor();
        expect(await card.innerText()).toContain(`0 of ${total} steps done`);
        const body = await page.locator("body").innerText();
        expect(body).not.toContain("Compare team access");
        if (role === "staff") {
          expect(body).not.toContain("Review payment methods");
          await page.keyboard.press("Control+K");
        } else {
          expect(body).not.toContain("Work unassigned cases");
          await card.getByRole("button", { name: "Open Quick jump", exact: true }).click();
        }
        await page.locator("#admin-quick-nav-dialog").waitFor();
        await page.keyboard.press("Escape");
        await page.locator("#admin-quick-nav-dialog").waitFor({ state: "detached" });
        await card.getByText(`1 of ${total} steps done`, { exact: true }).waitFor();
        const widths = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
        expect(consoleErrors).toEqual([]);
      },
      TEST_TIMEOUT,
    );
  }

  test(
    "an older account can reopen Start Here from Page Help without losing the explicit entry",
    async () => {
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/applications`);
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      await page.getByText("How this page works", { exact: true }).click();
      await page.getByRole("button", { name: "Open Start Here on Today", exact: true }).click();
      await page.waitForURL(/\/admin\/tasks/);
      const card = page.locator("#admin-start-here");
      await card.getByRole("heading", { level: 2, name: "Admin Start Here" }).waitFor();
      expect(await card.innerText()).toContain("0 of 7 steps done");
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  test(
    "admin compares role pages and previews invite and role-change confirmations without sending",
    async () => {
      let invitePosts = 0;
      let rolePatches = 0;
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (request.method() === "POST" && path === "/api/admin/access/invites") invitePosts++;
        if (request.method() === "PATCH" && path.startsWith("/api/admin/access/users/")) {
          rolePatches++;
        }
      });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.route("**/api/admin/access/users", (route) =>
        route.fulfill({
          json: {
            users: [
              userRow(ACCOUNTS.admin!.id, ACCOUNTS.admin!.id, ACCOUNTS.admin!.email, "admin"),
              userRow("target-user", "auth-target-user", "colleague@example.test", "staff"),
            ],
            summary: { active: 2, pending: 0, disabled: 0 },
          },
        }),
      );
      await page.route("**/api/admin/access/audit*", (route) =>
        route.fulfill({ json: { audit: [], hasMore: false } }),
      );
      await page.goto(`${APP}/admin/access`);
      await page.getByRole("heading", { level: 1, name: "Access management" }).waitFor();
      await page.getByText("Compare pages for all three roles", { exact: true }).click();
      await page.locator('[data-role-preview="admin"] ul').waitFor();
      const adminPages = await page.locator('[data-role-preview="admin"] ul').innerText();
      const staffPages = await page.locator('[data-role-preview="staff"] ul').innerText();
      const treasurerPages = await page.locator('[data-role-preview="treasurer"] ul').innerText();
      expect(adminPages).toContain("Access management");
      expect(staffPages).not.toContain("Access management");
      expect(treasurerPages).toContain("Supporters");
      expect(treasurerPages).not.toContain("Applications");

      await page.getByRole("button", { name: "Invite user", exact: true }).click();
      const inviteDialog = page.getByRole("dialog");
      await inviteDialog.waitFor();
      await inviteDialog.locator('input[name="email"]').fill("colleague@example.test");
      await inviteDialog.getByRole("combobox").click();
      await page.getByRole("option", { name: "Treasurer", exact: true }).click();
      const previewSummary = inviteDialog.getByText("Preview pages this role can open: Treasurer", {
        exact: true,
      });
      await previewSummary.click();
      const invitePreview = inviteDialog.locator('[data-role-preview="treasurer"] ul');
      await invitePreview.waitFor();
      expect(await invitePreview.innerText()).toContain("Supporters");
      await inviteDialog.getByRole("button", { name: "Send invite", exact: true }).click();
      const inviteAlert = page.getByRole("alertdialog");
      await inviteAlert.waitFor();
      expect(await inviteAlert.innerText()).toContain(
        "Invite colleague@example.test to the admin with the Treasurer role.",
      );
      expect(await inviteAlert.locator('[data-role-preview="treasurer"] ul').innerText()).toContain(
        "Supporters",
      );
      await inviteAlert.getByRole("button", { name: "Cancel", exact: true }).click();
      await inviteAlert.waitFor({ state: "hidden" });

      await page.getByRole("combobox", { name: "Role: colleague@example.test" }).click();
      await page.getByRole("option", { name: "Treasurer", exact: true }).click();
      const changeAlert = page.getByRole("alertdialog");
      await changeAlert.waitFor();
      const changeText = await changeAlert.innerText();
      for (const label of [
        "Change role?",
        "Page access changes",
        "Can now open",
        "Supporters",
        "Can no longer open",
        "Applications",
      ]) {
        expect(changeText).toContain(label);
      }
      await changeAlert.getByRole("button", { name: "Cancel", exact: true }).click();
      await changeAlert.waitFor({ state: "hidden" });
      expect(invitePosts).toBe(0);
      expect(rolePatches).toBe(0);
      // Radix's scroll-lock singleton tries to inject its un-nonced <style> under the strict CSP;
      // this is a pre-existing dependency warning on Select/AlertDialog, not a workflow error.
      const unexpected = consoleErrors.filter(
        (message) =>
          !(
            message.includes("Applying inline style violates") &&
            message.includes("Content Security Policy directive")
          ),
      );
      expect(unexpected).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  const setupHistoryResponse = {
    checkedAt: "2026-12-20T12:00:00.000Z",
    complete: true,
    unavailableSources: [],
    items: [
      {
        id: "payment:p1",
        source: "payment_methods",
        action: "payment_method.updated",
        actorEmail: "admin@example.test",
        target: { kind: "payment_method", method: "fps", reference: "AAAAAA" },
        timestamp: "2026-12-20T02:30:00.000Z",
      },
      {
        id: "status:s1",
        source: "adoption_statuses",
        action: "adoption_status.created",
        actorEmail: "ops@example.test",
        target: {
          kind: "adoption_status",
          labelZh: "待聯絡",
          labelEn: "To contact",
          reference: "BBBBBB",
        },
        timestamp: "2026-12-20T01:30:00.000Z",
      },
      {
        id: "access:a1",
        source: "access",
        action: "access.role_changed",
        actorEmail: "admin@example.test",
        target: { kind: "access_account", role: "staff", reference: "CCCCCC" },
        timestamp: "2026-12-20T00:30:00.000Z",
      },
      {
        id: "policy:v1",
        source: "volunteer_policy",
        action: "volunteer_policy.version_saved",
        actorEmail: "admin@example.test",
        target: { kind: "volunteer_policy", reference: "DDDDDD" },
        timestamp: "2026-12-19T23:30:00.000Z",
      },
    ],
  };

  test(
    "admin sees the bounded Recent setup changes history with Hong Kong timestamps and settings links",
    async () => {
      let historyReads = 0;
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.route("**/api/admin/setup-health", (route) =>
        route.fulfill({
          json: { checks: [], checkedAt: "2026-12-20T12:00:00.000Z" },
        }),
      );
      await page.route("**/api/admin/setup-history", (route) => {
        historyReads++;
        return route.fulfill({ json: setupHistoryResponse });
      });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/setup`);
      await page.getByRole("heading", { level: 1, name: "Setup and checks" }).waitFor();
      await page.getByRole("heading", { name: "Recent setup changes", exact: true }).waitFor();
      await page.locator("summary").filter({ hasText: "Show all 4" }).click();
      const body = await page.locator("body").innerText();
      for (const label of [
        "Updated payment method",
        "FPS · #AAAAAA",
        "Created adoption status",
        "To contact · #BBBBBB",
        "Changed role",
        "Staff · #CCCCCC",
        "Saved volunteer policy version",
        "Volunteer policy version · #DDDDDD",
        "By admin@example.test",
        "20 Dec 2026 (Sun) 10:30",
      ]) {
        expect(body, label).toContain(label);
      }
      for (const href of [
        "/admin/payment-methods",
        "/admin/coordinator/statuses",
        "/admin/access",
        "/admin/volunteers/settings",
      ]) {
        expect((await page.locator(`a[href="${href}"]`).count()) > 0).toBe(true);
      }
      expect(historyReads).toBe(1);
      expect(consoleErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  for (const role of ["staff", "treasurer"] as const) {
    test(
      `${role} does not see or request the admin-only Recent setup changes history`,
      async () => {
        let historyReads = 0;
        await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
        await page.setViewportSize({ width: 390, height: 844 });
        await page.route("**/api/admin/setup-health", (route) =>
          route.fulfill({
            json: { checks: [], checkedAt: "2026-12-20T12:00:00.000Z" },
          }),
        );
        await page.route("**/api/admin/setup-history", (route) => {
          historyReads++;
          return route.fulfill({ json: setupHistoryResponse });
        });
        await signIn(`${role}@e2e.test`);
        await page.waitForURL(SIGN_IN_LANDING);
        await page.goto(`${APP}/admin/setup`);
        await page.getByRole("heading", { level: 1, name: "Setup and checks" }).waitFor();
        const body = await page.locator("body").innerText();
        expect(body).not.toContain("Recent setup changes");
        expect(historyReads).toBe(0);
        const widths = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
        expect(consoleErrors).toEqual([]);
      },
      TEST_TIMEOUT,
    );
  }
});

describe("sprint 12c shared completion and queue context", () => {
  test(
    "admin completes an expired item with keyboard, focuses completion and keeps page context",
    async () => {
      await page.setViewportSize({ width: 1280, height: 850 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      const first = crypto.randomUUID();
      const second = crypto.randomUUID();
      const items = [
        {
          entity_id: first,
          title: "Older fixture",
          publication_state: "published",
          effective_until: "2026-01-01T00:00:00Z",
        },
        {
          entity_id: second,
          title: "Newer fixture",
          publication_state: "draft",
          effective_until: "2026-02-01T00:00:00Z",
        },
      ];
      fake.respond("/rest/v1/rpc/editorial_quality_queue", () =>
        Response.json({ items, total: items.length }),
      );
      await page.route(`**/api/admin/content/${first}**`, async (route) => {
        if (route.request().method() === "POST") {
          items.shift();
          return route.fulfill({ json: { content: { id: first, status: "archived" } } });
        }
        return route.fulfill({
          json: {
            content: {
              id: first,
              title: "Older fixture",
              status: "published",
              version: 3,
              contentClass: "verified",
              summary: "Older summary",
              body: "Older body",
              effectiveFrom: "2025-04-01T00:00:00Z",
              effectiveUntil: "2026-01-01T00:00:00Z",
              links: [],
              media: [],
              updates: [],
            },
          },
        });
      });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/content?quality=expired&backlog=content&qualityPage=2`);
      await page.getByRole("heading", { name: "Older fixture", exact: true }).waitFor();
      const archive = page.getByRole("button", { name: "Archive", exact: true });
      await archive.focus();
      await page.keyboard.press("Enter");
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Archive", exact: true })
        .press("Enter");
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await page.getByText("Content archived.", { exact: true }).waitFor();
      await page.getByRole("heading", { name: "Newer fixture", exact: true }).waitFor();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Completion result",
      );
      expect(
        await page
          .getByRole("link", { name: "Back to filtered queue", exact: true })
          .getAttribute("href"),
      ).toBe("/admin/content?quality=expired&qualityPage=2");
      expect(
        await page.getByRole("link", { name: "View record", exact: true }).getAttribute("href"),
      ).toBe(`/admin/content/${first}?quality=expired&backlog=content&qualityPage=2`);
      const next = page.getByRole("button", { name: "Next item in this queue", exact: true });
      await next.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.id === "focus-current-item");
    },
    TEST_TIMEOUT,
  );

  test(
    "staff declines a missing photo at phone width and keeps the combined filter",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      const cat = crypto.randomUUID();
      const dog = crypto.randomUUID();
      const animals = [
        {
          id: cat,
          name: "Fixture Cat",
          nameEn: "Fixture",
          type: "cat",
          publicationState: "published",
        },
        { id: dog, name: "Fixture Dog", nameEn: null, type: "dog", publicationState: "draft" },
      ];
      const declined: string[] = [];
      fake.respond("/rest/v1/rpc/admin_photo_backlog", async (request) => {
        const skipped = new Set<string>((await request.json()).p_skip ?? []);
        const visible = animals.filter(
          (animal) => !skipped.has(animal.id) && !declined.includes(animal.id),
        );
        return Response.json({
          remaining: visible.length,
          animal: visible[0]
            ? {
                id: visible[0].id,
                name: visible[0].name,
                nameEn: visible[0].nameEn,
                type: visible[0].type,
                publicationState: visible[0].publicationState,
              }
            : null,
        });
      });
      fake.respond("/rest/v1/rpc/decline_animal_public_photo", async (request) => {
        declined.push((await request.json()).p_animal);
        return Response.json({ kind: "declined" });
      });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin?section=cat&missingPhoto=true&combined=true&backlog=photo`);
      await page.getByRole("heading", { name: /Fixture Cat/ }).waitFor();
      await page.getByRole("button", { name: "No public photo", exact: true }).click();
      await page.getByRole("region", { name: "Completion result" }).waitFor();
      await page.getByText("Marked as having no public photo.", { exact: true }).waitFor();
      await page.getByRole("heading", { name: "Fixture Dog", exact: true }).waitFor();
      const filteredBack = await page
        .getByRole("link", { name: "Back to filtered queue", exact: true })
        .getAttribute("href");
      expect(filteredBack).toContain("/admin?");
      expect(filteredBack).toContain("section=cat");
      expect(filteredBack).toContain("missingPhoto=true");
      expect(filteredBack).toContain("combined=true");
      expect(filteredBack).not.toContain("backlog=");
      expect(
        await page.getByRole("link", { name: "View record", exact: true }).getAttribute("href"),
      ).toBe(`/admin/animals/${cat}/edit?section=cat&missingPhoto=true&combined=true`);
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer keeps supporter filters and finds manual donation under More actions",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      const supporter = {
        id: "sup-1",
        name: "Fixture Supporter",
        email: "fixture@example.org",
        phone: null,
        language: "zh-HK",
        tags: [],
        roles: ["donor"],
        deletedAt: null,
        source: "admin_manual",
        createdAt: "2026-06-01T10:00:00Z",
        updatedAt: "2026-10-01T02:30:00Z",
        editVersion: 1,
        lastGiftAt: null,
        lastGiftAmountCents: null,
        lifetimeAmountCents: 0,
        donationCount: 0,
        receiptNeeded: false,
        emailConsent: null,
        whatsappConsent: null,
        donations: [],
        payments: [],
        receipts: [],
        consents: [],
        messages: [],
        auditLogs: [],
        volunteer: { registrations: [] },
        adoption: { profiles: [], cases: [], followups: [], successfulAdoptions: [] },
        timeline: [],
      };
      await page.route("**/api/admin/supporters/sup-1", (route) =>
        route.fulfill({ json: { supporter } }),
      );
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/supporters/sup-1?role=donor&page=2`);
      await page.getByRole("heading", { name: "Fixture Supporter", exact: true }).waitFor();
      const supporterBack = page.locator('a[href="/admin/supporters?role=donor&page=2"]');
      await supporterBack.waitFor();
      expect(await supporterBack.getAttribute("href")).toBe("/admin/supporters?role=donor&page=2");
      await page.getByRole("button", { name: "Edit supporter", exact: true }).waitFor();
      expect(
        await page.getByRole("button", { name: "Manual donation", exact: true }).isVisible(),
      ).toBe(false);
      await page.getByText("More actions", { exact: true }).click();
      await page
        .getByRole("button", { name: "Manual donation", exact: true })
        .waitFor({ state: "visible" });
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
    },
    TEST_TIMEOUT,
  );

  test(
    "staff sees adoption record context and Refresh under More actions",
    async () => {
      await page.setViewportSize({ width: 1280, height: 850 });
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      const id = crypto.randomUUID();
      const stage = {
        id: crypto.randomUUID(),
        category: "adoption_case",
        key: "new",
        labelZh: "New",
        labelEn: "New",
        isActive: true,
        isClosing: false,
        isFinal: false,
        sortOrder: 1,
        color: null,
      };
      const adoptionCase = {
        id,
        applicantName: "Fixture applicant",
        applicantPhone: "00000000",
        applicantEmail: null,
        applicantAddress: null,
        animalType: "cat",
        requestedAnimalName: "Fixture cat",
        housingType: null,
        familySize: null,
        existingPets: null,
        reason: null,
        createdAt: "2026-12-01T08:00:00Z",
        closedAt: null,
        status: stage,
        assignedTo: null,
        assessmentRevision: 0,
        matches: [],
        followups: [],
        assessment: {},
        preferences: {},
        publicAdoption: null,
        successfulAdoption: null,
        successfulAdoptions: [],
      };
      await page.route("**/api/admin/adoptions/statuses", (route) =>
        route.fulfill({ json: { statuses: [stage] } }),
      );
      await page.route(`**/api/admin/adoptions/cases/${id}`, (route) =>
        route.fulfill({ json: { case: adoptionCase } }),
      );
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(
        `${APP}/admin/applications/${id}?workflow=case&backlog=case&owner=unassigned&page=2&focus_queue=unassigned`,
      );
      await page.getByRole("heading", { name: "Fixture applicant", exact: true }).waitFor();
      expect(
        await page
          .getByRole("link", { name: "Back to filtered queue", exact: true })
          .getAttribute("href"),
      ).toBe("/admin/applications?owner=unassigned&page=2");
      expect(await page.getByRole("button", { name: "Refresh", exact: true }).isVisible()).toBe(
        false,
      );
      await page.getByText("More actions", { exact: true }).click();
      await page
        .getByRole("button", { name: "Refresh", exact: true })
        .waitFor({ state: "visible" });
      await page.getByText("Case background", { exact: true }).click();
      const fullCase = await page
        .getByRole("link", { name: "Advanced full case record", exact: true })
        .getAttribute("href");
      expect(fullCase).toContain(`/admin/applications/${id}`);
      expect(fullCase).toContain("owner=unassigned");
      expect(fullCase).toContain("page=2");
      expect(fullCase).toContain("backlog=case");
      expect(fullCase).toContain("focus_queue=unassigned");
      expect(fullCase).not.toContain("workflow=case");

      await page.goto(`${APP}/admin/applications/${id}?owner=unassigned&page=2`);
      await page.getByRole("heading", { name: "Fixture applicant", exact: true }).waitFor();
      const continueLink = await page
        .getByRole("link", { name: "Continue this case", exact: true })
        .getAttribute("href");
      expect(continueLink).toContain(`/admin/applications/${id}`);
      expect(continueLink).toContain("owner=unassigned");
      expect(continueLink).toContain("page=2");
      expect(continueLink).toContain("workflow=case");
      expect(await page.getByRole("button", { name: "Refresh", exact: true }).isVisible()).toBe(
        false,
      );
    },
    TEST_TIMEOUT,
  );

  test(
    "treasurer confirms a manual payment and sees the completion bar",
    async () => {
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.setViewportSize({ width: 390, height: 844 });
      const fixture = {
        id: "payment-focus-fixture",
        provider: "fps",
        provider_ref: "E2E-FPS-HINT",
        status: "pending",
        amount_cents: 12500,
        bank_reference: null,
        created_at: "2026-12-15T02:00:00Z",
        donation: {
          id: "donation-focus-fixture",
          status: "pending",
          purpose: "general",
          receipt_requested: false,
          supporter: { name: "Fixture payment donor" },
        },
      };
      let credited = false;
      await page.route("**/api/admin/payments?*", (route) => {
        if (new URL(route.request().url()).searchParams.get("exception") === "manual") {
          return route.fulfill({
            json: { payments: credited ? [] : [fixture], total: credited ? 0 : 1 },
          });
        }
        return route.fulfill({
          json: {
            payments: [],
            receipts: [],
            total: 0,
            summary: { awaitingReconcile: 0, awaitingReceipt: 0, confirmedAmountCents: 0 },
          },
        });
      });
      await page.route("**/api/admin/finance/activity", (route) =>
        route.fulfill({ json: { activity: [] } }),
      );
      await page.route(`**/api/admin/payments/${fixture.id}/reconcile`, (route) => {
        credited = true;
        return route.fulfill({ json: { kind: "applied", deliveryStatus: "complete" } });
      });
      await signIn("treasurer@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/payments?backlog=payment`);
      await page
        .getByRole("heading", { name: "Clear today's manual payment confirmations", exact: true })
        .waitFor();
      await page.getByRole("button", { name: "Review payment", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("textbox").fill("FIXTURE-BANK-CREDIT");
      await dialog.getByRole("button", { name: "Confirm payment", exact: true }).click();
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await page.getByText("Manual payment confirmed.", { exact: true }).waitFor();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Completion result",
      );
      const back = await page
        .getByRole("link", { name: "Back to filtered queue", exact: true })
        .getAttribute("href");
      expect(back).toBe("/admin/payments");
      expect(
        await page.getByRole("button", { name: "Next item in this queue", exact: true }).count(),
      ).toBe(0);
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
    },
    TEST_TIMEOUT,
  );

  test(
    "admin approves a sponsorship proof and keeps the pending filter",
    async () => {
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      const first = crypto.randomUUID();
      const second = crypto.randomUUID();
      const stamp = "2026-12-18T02:00:00Z";
      const pledges = [
        {
          id: first,
          supporterId: crypto.randomUUID(),
          supporterName: "Fixture sponsor A",
          supporterEmail: null,
          monthlyTier: "100",
          amountCents: 10000,
          currency: "HKD",
          language: "zh-HK",
          status: "provisional",
          createdAt: stamp,
          updatedAt: stamp,
        },
        {
          id: second,
          supporterId: crypto.randomUUID(),
          supporterName: "Fixture sponsor B",
          supporterEmail: null,
          monthlyTier: "100",
          amountCents: 10000,
          currency: "HKD",
          language: "zh-HK",
          status: "provisional",
          createdAt: stamp,
          updatedAt: stamp,
        },
      ];
      let approved = false;
      await page.route("**/api/admin/sponsorships/pledges?*", (route) =>
        route.fulfill({
          json: {
            pledges: approved ? pledges.slice(1) : pledges,
            total: approved ? 1 : 2,
          },
        }),
      );
      const proof = {
        revision: 1,
        id: crypto.randomUUID(),
        pledgeId: first,
        storagePath: null,
        fileName: null,
        fileType: null,
        fileSize: null,
        paymentMethod: "fps",
        reference: "FIXTURE-PROOF",
        amountCents: 10000,
        paymentDate: "2026-12-18",
        reviewStatus: "pending",
        source: "public",
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
        createdAt: stamp,
      };
      await page.route(`**/api/admin/sponsorships/pledges/${first}`, (route) => {
        if (route.request().method() !== "GET") {
          return route.fulfill({ status: 500, json: { error: "mutations disabled" } });
        }
        return route.fulfill({
          json: {
            pledge: {
              ...pledges[0],
              notes: null,
              supporterPhone: null,
              contactSubmission: null,
              preferences: [],
              proofHistory: [proof],
              currentProof: proof,
              periods: [],
              assignments: [],
              needsAnimal: false,
              recentAuditLog: [],
            },
          },
        });
      });
      await page.route(`**/api/admin/sponsorships/pledges/${first}/review`, (route) => {
        approved = true;
        return route.fulfill({ json: { kind: "approved" } });
      });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin/sponsorships?proof=pending&backlog=proof`);
      await page
        .getByRole("heading", { name: "Clear today's sponsorship proofs", exact: true })
        .waitFor();
      await page.getByRole("button", { name: "Open proof and pledge", exact: true }).click();
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await page
        .getByText("Proof approved and the pledge status updated.", { exact: true })
        .waitFor();
      await page.getByText("Fixture sponsor B", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Next item in this queue", exact: true }).waitFor();
      const back = await page
        .getByRole("link", { name: "Back to filtered queue", exact: true })
        .getAttribute("href");
      expect(back).toContain("/admin/sponsorships?");
      expect(back).toContain("proof=pending");
      expect(back).not.toContain("backlog=");
    },
    TEST_TIMEOUT,
  );

  test(
    "staff completes a volunteer registration and keeps the pending queue",
    async () => {
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      await page.setViewportSize({ width: 390, height: 844 });
      let status = "pending";
      await page.route("**/api/admin/volunteers/registrations/registration-1", (route) =>
        route.fulfill({
          json: {
            registration: {
              id: "registration-1",
              updatedAt: "2026-12-19T00:00:00.000Z",
              contactName: "Fixture volunteer",
              contactEmail: "fixture@example.test",
              contactPhone: "00000000",
              status,
              attendanceStatus: "not_marked",
              participantCount: 1,
              registrationType: "individual",
              activity: {
                title: "Fixture activity",
                location: "Fixture venue",
                startsAt: "2026-12-19T00:00:00.000Z",
                endsAt: "2026-12-19T02:00:00.000Z",
                status: "published",
                remainingCapacity: 4,
              },
            },
          },
        }),
      );
      await page.route("**/api/admin/volunteers/registrations/registration-1/status", (route) => {
        status = route.request().postDataJSON().status;
        return route.fulfill({ json: { ok: true } });
      });
      await signIn("staff@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(
        `${APP}/admin/volunteers/registrations/registration-1?return_from=tasks&pending_scope=all&page=1&backlog=volunteer`,
      );
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await page.getByText("Review result saved.", { exact: true }).waitFor();
      const next = page.getByRole("link", { name: "Next item in this queue", exact: true });
      await next.waitFor();
      const nextHref = await next.getAttribute("href");
      expect(nextHref).toContain("/admin/volunteers/tasks?");
      expect(nextHref).toContain("pending_scope=all");
      expect(nextHref).toContain("backlog=volunteer");
      const back = await page
        .getByRole("link", { name: "Back to filtered queue", exact: true })
        .getAttribute("href");
      expect(back).toContain("/admin/volunteers/tasks?");
      expect(back).toContain("pending_scope=all");
      expect(back).not.toContain("backlog=");
      expect(await page.getByRole("button", { name: "Approve", exact: true }).count()).toBe(0);
    },
    TEST_TIMEOUT,
  );

  test(
    "admin retries a failed media repair and sees the next item and record links",
    async () => {
      await page.addInitScript(() => localStorage.setItem("hkscda-admin-language", "en"));
      let items = [
        {
          kind: "animal",
          itemId: "item-1",
          entityId: "animal-entity-1",
          status: "failed",
          attempts: 3,
          nextRetryAt: null,
          lastErrorCode: "E_TIMEOUT",
          createdAt: "2026-12-18T02:00:00Z",
        },
        {
          kind: "content",
          itemId: "item-2",
          entityId: "content-entity-2",
          status: "failed",
          attempts: 1,
          nextRetryAt: null,
          lastErrorCode: "E_COPY",
          createdAt: "2026-12-18T03:00:00Z",
        },
      ];
      await page.route("**/api/admin/media-repairs", (route) => {
        if (route.request().method() === "POST") {
          items = items.slice(1);
          return route.fulfill({ json: { retried: true } });
        }
        return route.fulfill({
          json: { pending: 0, claimed: 0, failed: items.length, oldestAgeSeconds: 600, items },
        });
      });
      await signIn("admin@e2e.test");
      await page.waitForURL(SIGN_IN_LANDING);
      await page.goto(`${APP}/admin?section=cat&backlog=media`);
      await page
        .getByRole("heading", { name: "Clear today's failed public media repairs", exact: true })
        .waitFor();
      await page.getByRole("button", { name: "Review and retry", exact: true }).click();
      await page.getByLabel("Reason for retrying (what you fixed)").fill("Fixed the source file");
      await page.getByLabel("I have checked and fixed the cause of the failure").check();
      await page.getByRole("button", { name: "Record reason and retry", exact: true }).click();
      const completion = page.getByRole("region", { name: "Completion result" });
      await completion.waitFor();
      await page.getByText("The public media repair was queued again.", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Next item in this queue", exact: true }).waitFor();
      expect(
        await page.getByRole("link", { name: "View record", exact: true }).getAttribute("href"),
      ).toBe("/admin/animals/animal-entity-1/edit?section=cat");
      const back = await page
        .getByRole("link", { name: "Back to filtered queue", exact: true })
        .getAttribute("href");
      expect(back).toContain("/admin?");
      expect(back).toContain("section=cat");
      expect(back).toContain("#media-repairs");
      expect(back).not.toContain("backlog=");
    },
    TEST_TIMEOUT,
  );
});
