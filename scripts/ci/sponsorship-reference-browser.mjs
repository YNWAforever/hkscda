import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";

const app = "http://127.0.0.1:57440";
const localApi = "http://127.0.0.1:55321";
assert.equal(process.env.SUPABASE_URL, localApi, "This test requires local Supabase");
const db = createClient(localApi, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const supporterId = randomUUID();
const pledgeId = randomUUID();
const reference = "SP-" + pledgeId.slice(0, 8).toUpperCase();
const supporter = "Test pledge " + supporterId.slice(0, 8);
const email = supporterId + "@example.test";
const animal = "Local test sponsor cat";
const animalId = randomUUID();
const adminEmail = "admin-" + randomUUID() + "@example.test";
const password = randomUUID() + "Qa1!";
const summary = [reference, supporter, email, "待付款", "HK$100.00/月"];

function checked({ data, error }) {
  if (error) throw Error(error.message);
  return data;
}

async function verifyViewport(browser, label, viewport) {
  const page = await browser.newPage({ viewport });
  try {
    await page.goto(app + "/admin/login");
    const submit = page.locator("form button[type=submit]:enabled");
    await submit.waitFor();
    await page.locator("#admin-login-email").fill(adminEmail);
    await page.locator("#admin-login-password").fill(password);
    await submit.click();
    await page.waitForURL((url) => /^\/admin\/tasks\/?$/.test(url.pathname));
    await page.goto(app + "/admin/sponsorships");

    const search = page.getByRole("textbox", { name: "搜尋支持者姓名、電郵或編號" });
    const review = page.getByRole("button", { name: "審核 " + supporter, exact: true });
    for (const stage of ["search", "reload"]) {
      const result = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname === "/api/admin/sponsorships/pledges" &&
          url.searchParams.get("q") === reference
        );
      });
      const [response] = await Promise.all([
        result,
        stage === "search" ? search.fill(reference) : page.reload(),
      ]);
      assert.equal(response.status(), 200);
      const list = await response.json();
      assert.equal(list.total, 1);
      assert.deepEqual(
        list.pledges.map((pledge) => pledge.id),
        [pledgeId],
      );
      await review.waitFor();
      assert.equal(await search.inputValue(), reference);
      const row = page.getByRole("row").filter({ has: review });
      assert.equal(await row.isVisible(), label === "Desktop");
      const listScope = label === "Desktop" ? row : page.locator("main");
      for (const value of summary) {
        await listScope
          .getByText(value, { exact: value !== "HK$100.00/月" })
          .filter({ visible: true })
          .first()
          .waitFor();
      }

      const [detail] = await Promise.all([
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/admin/sponsorships/pledges/" + pledgeId,
        ),
        review.click(),
      ]);
      assert.equal(detail.status(), 200);
      const { pledge } = await detail.json();
      assert.equal(pledge.id, pledgeId);
      assert.equal(pledge.currentProof, null);
      const panel = page.getByRole("dialog");
      for (const value of [...summary, animal]) {
        await panel.getByText(value).filter({ visible: true }).first().waitFor();
      }
      console.log(label, stage, "verified list and detail panel for", reference);
    }
  } finally {
    await page.close();
  }
}

const { user } = checked(
  await db.auth.admin.createUser({ email: adminEmail, password, email_confirm: true }),
);
try {
  checked(
    await db
      .from("admin_user")
      .insert({ auth_user_id: user.id, email: adminEmail, role: "staff", status: "active" }),
  );
  checked(await db.from("supporter").insert({ id: supporterId, name: supporter, email }));
  checked(
    await db.from("animals").insert({
      id: animalId,
      name: animal,
      type: "sponsor",
      gender: "female",
      age: "2",
      status: "available",
      publication_state: "published",
      adoption_eligible: false,
      sponsorship_eligible: true,
      public_profile: {},
    }),
  );
  // A second pledge makes an ignored search filter fail even on an empty database.
  checked(
    await db.from("sponsorship_pledge").insert(
      [pledgeId, randomUUID()].map((id) => ({
        id,
        supporter_id: supporterId,
        monthly_tier: "100",
        amount_cents: 10000,
        language: "zh-HK",
        status: "pending_payment",
      })),
    ),
  );
  checked(
    await db.from("sponsorship_preference").insert({
      pledge_id: pledgeId,
      sponsor_animal_id: animalId,
      rank: 1,
      animal_name_snapshot: animal,
      animal_type_snapshot: "sponsor",
    }),
  );
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await verifyViewport(browser, "Desktop", { width: 1440, height: 1000 });
    await verifyViewport(browser, "Mobile", { width: 390, height: 844 });
  } finally {
    await browser.close();
  }
} finally {
  checked(await db.from("sponsorship_pledge").delete().eq("supporter_id", supporterId));
  checked(await db.from("supporter").delete().eq("id", supporterId));
  checked(await db.from("animals").delete().eq("id", animalId));
  checked(await db.from("admin_user").delete().eq("auth_user_id", user.id));
  checked(await db.auth.admin.deleteUser(user.id));
}
