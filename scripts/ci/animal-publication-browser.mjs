import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
const api = "http://127.0.0.1:55321",
  app = "http://127.0.0.1:57440";
assert.equal(process.env.SUPABASE_URL, api);
const service = createClient(api, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const unwrap = ({ data, error }) => {
  if (error) throw Error(error.message);
  return data;
};
const id = randomUUID(),
  email = "animal-" + id + "@example.test",
  password = randomUUID() + "Xx1!";
const name = "測試貓米粒",
  original = "米粒喜歡在窗邊休息。",
  edited = original + "多謝你關心米粒。";
const { user } = unwrap(
  await service.auth.admin.createUser({ email, password, email_confirm: true }),
);
unwrap(
  await service
    .from("admin_user")
    .insert({ auth_user_id: user.id, email, role: "admin", status: "active" }),
);
const seeded = unwrap(
  await service.rpc("animal_publication_command", {
    p_actor: user.id,
    p_command: {
      kind: "save",
      animal_id: id,
      expected_revision: 0,
      body: {
        type: "cat",
        name,
        gender: "female",
        status: "available",
        age: "2",
        description: original,
        adoption_eligible: true,
        sponsorship_eligible: false,
        publication_state: "published",
        public_profile: {},
        gallery: [],
      },
    },
  }),
);
assert.equal(seeded.kind, "saved");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const staff = await browser.newPage(),
    visitor = await browser.newPage();
  staff.setDefaultTimeout(45000);
  visitor.setDefaultTimeout(45000);
  staff.on("pageerror", (e) => console.log("Page error", e.message.slice(0, 200)));
  const button = (n) => staff.getByRole("button", { name: n, exact: true });
  const desc = staff.getByRole("textbox", { name: "描述", exact: true });
  await staff.goto(app + "/admin/login", { waitUntil: "networkidle" });
  await staff.locator("#admin-login-email").fill(email);
  await staff.locator("#admin-login-password").fill(password);
  await staff.locator("button[type=submit]").click();
  await staff
    .waitForURL((u) => u.pathname === "/admin/tasks" || u.pathname === "/admin/tasks/")
    .catch(async (e) => {
      console.log("Login status:", await staff.getByRole("alert").allTextContents());
      throw e;
    });
  await staff.goto(app + "/admin/animals/" + id + "/edit");
  await desc.waitFor();
  async function preview(value) {
    await button("預覽").click();
    await staff
      .getByRole("article", { name: "已儲存版本預覽" })
      .getByText(value, { exact: true })
      .waitFor();
  }
  async function publish(label) {
    const bar = staff
      .locator("section")
      .filter({ has: staff.getByRole("heading", { name: "發布", exact: true }) })
      .last();
    await bar.locator("select").selectOption("other");
    await bar.getByLabel("說明", { exact: true }).fill(label);
    await button("發布").click();
    // Publishing asks for confirmation; preview() has already shown the saved version.
    const dialog = staff.getByRole("alertdialog", { name: "發布此版本？" });
    await dialog.getByRole("button", { name: "確認發布", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await staff.getByRole("status").filter({ hasText: "公開頁面已更新" }).waitFor();
  }
  async function checkPublic(value) {
    await visitor.goto(app + "/animals/cat/" + id);
    await visitor.getByRole("heading", { name, exact: true }).waitFor();
    await visitor.locator("#rescue-and-adoption").getByText(value, { exact: true }).waitFor();
    assert.equal(
      (await visitor.locator("main").innerText()).includes("多謝你關心米粒。"),
      value === edited,
    );
    assert.equal(
      unwrap(await service.from("animals").select("description").eq("id", id).single()).description,
      value,
    );
  }
  async function save(value) {
    await desc.fill(value);
    await button("儲存草稿").click();
    await staff.getByRole("status").filter({ hasText: "草稿已儲存" }).waitFor();
    await staff.reload();
    await desc.waitFor();
    assert.equal(await desc.inputValue(), value);
    const draft = unwrap(
      await service.from("animal_draft").select("body,revision").eq("id", id).single(),
    );
    assert.equal(draft.body.description, value);
    return draft.revision;
  }
  assert.equal(await desc.inputValue(), original);
  await preview(original);
  await publish("Initial test animal");
  await checkPublic(original);
  console.log("Verified baseline for local test animal", id);
  const revision = await save(edited);
  await checkPublic(original);
  await preview(edited);
  await checkPublic(original);
  console.log(
    "Saved and previewed revision",
    revision,
    "while anonymous page and public row retained the original",
  );
  await publish("Verify publication");
  await checkPublic(edited);
  console.log("Verified edited description publicly visible");
  const restored = await save(original);
  await checkPublic(edited);
  await preview(original);
  await publish("Restore original");
  await checkPublic(original);
  console.log("Verified restored revision", restored, "in the public browser and database");
} finally {
  await browser.close();
}
