import { describe, expect, test } from "bun:test";
import { expectNoChineseText, renderAdminInChinese, renderAdminInEnglish } from "../i18n/testing";

import type { AdminIdentity } from "../../../lib/admin/access";
import type { PaymentPublicConfig } from "../../../lib/paymentPublicConfig/types";
import { PaymentMethodsManagementView } from "./PaymentMethodsManagement";
import {
  emptyPaymentMethodDraftForm,
  paymentMethodDraftFormForConfig,
  type PaymentMethodFieldErrors,
} from "./paymentMethodsLogic";

const BASE_CONFIG: PaymentPublicConfig = {
  id: "11111111-1111-1111-1111-111111111111",
  method: "fps",
  isPubliclyVisible: true,
  displayLabelZh: "轉數快 FPS",
  displayLabelEn: "FPS",
  sortOrder: 2,
  details: {},
  state: "in_review",
  version: 2,
  createdBy: "admin-1",
  updatedBy: "admin-1",
  editedBy: ["admin-1"],
  submittedBy: "admin-1",
  submittedAt: "2026-08-31T00:00:00Z",
  publishedBy: null,
  publishedAt: null,
  archivedBy: null,
  archivedAt: null,
  createdAt: "2026-08-31T00:00:00Z",
  updatedAt: "2026-08-31T00:00:00Z",
};

const TREASURER_1: AdminIdentity = {
  id: "admin-1",
  authUserId: "auth-1",
  email: "treasurer1@example.com",
  role: "treasurer",
  status: "active",
};
const TREASURER_2: AdminIdentity = {
  id: "admin-2",
  authUserId: "auth-2",
  email: "treasurer2@example.com",
  role: "treasurer",
  status: "active",
};
/** A staff member can draft and submit, but never approve, so the screen must say why. */
const STAFF: AdminIdentity = {
  id: "admin-3",
  authUserId: "auth-3",
  email: "staff@example.com",
  role: "staff",
  status: "active",
};

function noop() {}

describe("PaymentMethodsManagementView", () => {
  test("disables Publish when the signed-in treasurer is the row's own submitter", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_1}
        configs={[BASE_CONFIG]}
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("核准並發布");
    expect(html).toContain('disabled=""');
    // The explanation must be reachable without a mouse hover: associated via
    // aria-describedby and rendered as always-visible text, not a title attribute.
    expect(html).toContain(`aria-describedby="publish-hint-${BASE_CONFIG.id}"`);
    expect(html).toContain("需要由另一位財務或管理員核准");
  });

  test("enables Publish for a different treasurer than the submitter", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_2}
        configs={[BASE_CONFIG]}
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("核准並發布");
    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain("aria-describedby");
    expect(html).not.toContain("需要由另一位財務或管理員核准");
  });

  test("BUG-38: disables Publish, with the hint, for a treasurer who edited a draft someone else submitted", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_2}
        configs={[{ ...BASE_CONFIG, editedBy: ["admin-1", "admin-2"] }]}
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("核准並發布");
    expect(html).toContain('disabled=""');
    expect(html).toContain(`aria-describedby="publish-hint-${BASE_CONFIG.id}"`);
    expect(html).toContain("需要由另一位財務或管理員核准");
  });

  test("shows an empty-state message when there are no configured payment methods", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_1}
        configs={[]}
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("尚未建立任何付款方式設定");
  });

  test("hides withdraw and publish actions when there is no signed-in identity", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={undefined}
        configs={[BASE_CONFIG]}
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).not.toContain("撤回");
    expect(html).not.toContain("核准並發布");
  });

  test("shows only the submit button, with a translated state label, for a draft config", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_1}
        configs={[{ ...BASE_CONFIG, state: "draft" }]}
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("提交審批");
    expect(html).not.toContain("撤回");
    expect(html).not.toContain("核准並發布");
    expect(html).toContain("草稿");
  });

  test("shows withdraw and publish, not submit, with a translated state label, for an in_review config", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_2}
        configs={[BASE_CONFIG]}
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("撤回");
    expect(html).toContain("核准並發布");
    expect(html).not.toContain("提交審批");
    expect(html).toContain("審閱中");
  });

  test("renders published and archived states read-only, with no action buttons", () => {
    for (const state of ["published", "archived"] as const) {
      const html = renderAdminInChinese(
        <PaymentMethodsManagementView
          identity={TREASURER_1}
          configs={[{ ...BASE_CONFIG, state }]}
          pending={false}
          onSubmit={noop}
          onWithdraw={noop}
          onPublish={noop}
        />,
      );
      expect(html).not.toContain("提交審批");
      expect(html).not.toContain("撤回");
      expect(html).not.toContain("核准並發布");
    }
  });

  test("shows the not-publicly-visible indicator when isPubliclyVisible is false", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_1}
        configs={[{ ...BASE_CONFIG, isPubliclyVisible: false }]}
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("未公開");
  });

  test("renders the error message when present", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_1}
        configs={[]}
        errorMessage="This configuration changed elsewhere. Reload before saving again."
        pending={false}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("This configuration changed elsewhere");
  });

  test("disables submit, withdraw, and publish buttons while a mutation is pending, regardless of canPublish", () => {
    const html = renderAdminInChinese(
      <PaymentMethodsManagementView
        identity={TREASURER_2}
        configs={[
          BASE_CONFIG,
          { ...BASE_CONFIG, id: "22222222-2222-2222-2222-222222222222", state: "draft" },
        ]}
        pending
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
      />,
    );
    expect(html).toContain("核准並發布");
    expect(html).toContain("撤回");
    expect(html).toContain("提交審批");
    // Every action button (submit, withdraw, publish) must be disabled while pending,
    // even though TREASURER_2 would otherwise be allowed to publish this row.
    expect((html.match(/disabled=""/g) ?? []).length).toBe(3);
  });
});

type ViewProps = Parameters<typeof PaymentMethodsManagementView>[0];

/** Renders the view in Chinese with the common props filled in. */
function renderView(overrides: Partial<ViewProps> = {}) {
  return renderAdminInChinese(
    <PaymentMethodsManagementView
      identity={TREASURER_2}
      configs={[BASE_CONFIG]}
      pending={false}
      onSubmit={noop}
      onWithdraw={noop}
      onPublish={noop}
      {...overrides}
    />,
  );
}

const WITH_DETAILS: PaymentPublicConfig = {
  ...BASE_CONFIG,
  details: { payableTo: "示範收款人乙", identifier: "TEST-FPS-B" },
};

describe("payment authoring round 2", () => {
  test("issue 1: shows an approver the whole instruction publish would make public, and its version", () => {
    const html = renderView({ configs: [WITH_DETAILS] });
    expect(html).toContain("示範收款人乙");
    expect(html).toContain("TEST-FPS-B");
    expect(html).toContain("轉數快 FPS");
    expect(html).toContain("FPS");
    expect(html).toContain("收款人");
    expect(html).toContain("付款識別碼");
    // The version being approved is one readable phrase in the row, not two separated cells.
    expect(html).toContain("版本 2");
  });

  test("issue 1: warns when an fps row would publish without the public instruction details", () => {
    const html = renderView({ configs: [{ ...BASE_CONFIG, details: {} }] });
    expect(html).toContain("未填寫收款人或付款識別碼");
  });

  test("issue 2: offers Add from the empty list and renders a blank create form", () => {
    const html = renderView({
      configs: [],
      onStartCreate: noop,
      form: emptyPaymentMethodDraftForm(1),
    });
    expect(html).toContain("新增付款方式設定");
    expect(html).toContain("中文顯示名稱");
    expect(html).toContain("英文顯示名稱");
    expect(html).toContain("轉數快及 PayMe 必須填寫收款人及付款識別碼");
    expect(html).toContain("儲存草稿");
    expect(html).toContain('value="fps"');
  });

  test("issue 2: prefills the edit form from a saved draft and names the version it saves over", () => {
    const draft = { ...WITH_DETAILS, state: "draft" as const };
    const html = renderView({
      configs: [draft],
      form: paymentMethodDraftFormForConfig(draft),
      onStartEdit: noop,
    });
    expect(html).toContain("編輯付款方式設定");
    expect(html).toContain('value="轉數快 FPS"');
    expect(html).toContain('value="示範收款人乙"');
    expect(html).toContain('value="TEST-FPS-B"');
    expect(html).toContain("版本 2");
    expect(html).toContain("儲存草稿");
  });

  test("issue 2: offers Edit draft only on draft rows", () => {
    expect(
      renderView({ configs: [{ ...WITH_DETAILS, state: "draft" }], onStartEdit: noop }),
    ).toContain("編輯草稿");
    expect(renderView({ configs: [WITH_DETAILS], onStartEdit: noop })).not.toContain("編輯草稿");
  });

  test("roles: staff can add, edit and submit, but the approve button is disabled and explained", () => {
    const html = renderView({
      identity: STAFF,
      configs: [{ ...WITH_DETAILS, state: "draft" }, WITH_DETAILS],
      onStartEdit: noop,
      onStartCreate: noop,
    });
    expect(html).toContain("新增付款方式設定");
    expect(html).toContain("編輯草稿");
    expect(html).toContain("提交審批");
    expect(html).toContain("核准並發布");
    expect(html).toContain('disabled=""');
    expect(html).toContain("只有財務或管理員可以核准。");
    expect(html).toContain(`aria-describedby="publish-hint-${BASE_CONFIG.id}"`);
  });

  test("roles: a treasurer who is not the submitter gets no warning next to Approve", () => {
    const html = renderView({ identity: TREASURER_2, configs: [WITH_DETAILS] });
    expect(html).not.toContain("只有財務或管理員可以核准。");
    expect(html).not.toContain("需要由另一位財務或管理員核准");
    expect(html).not.toContain("aria-describedby");
  });

  test("roles: the treasurer who submitted gets the four-eyes warning instead", () => {
    const html = renderView({ identity: TREASURER_1, configs: [WITH_DETAILS] });
    expect(html).toContain("需要由另一位財務或管理員核准");
    expect(html).toContain('disabled=""');
  });

  test("issue 2: renders the form's validation errors", () => {
    const fieldErrors: PaymentMethodFieldErrors = {
      displayLabelZh: "required",
      payableTo: "required",
    };
    const html = renderView({ configs: [], form: emptyPaymentMethodDraftForm(), fieldErrors });
    expect((html.match(/此欄必須填寫。/g) ?? []).length).toBe(2);
  });

  test("English form and review copy leaves no Chinese behind", () => {
    const html = renderAdminInEnglish(
      <PaymentMethodsManagementView
        identity={TREASURER_2}
        configs={[
          {
            ...WITH_DETAILS,
            details: { payableTo: "Test Payee", identifier: "TEST-FPS-B" },
          },
        ]}
        pending={false}
        form={emptyPaymentMethodDraftForm()}
        onSubmit={noop}
        onWithdraw={noop}
        onPublish={noop}
        onStartCreate={noop}
        onStartEdit={noop}
        onChangeForm={noop}
        onCancelForm={noop}
        onSaveForm={noop}
      />,
    );
    expectNoChineseText(html, { allow: ["轉數快 FPS"] });
    for (const text of [
      "Payment method settings",
      "Add payment method setting",
      "Chinese display name",
      "English display name",
      "Payable to",
      "Payment identifier",
      "Save draft",
      "Version",
    ]) {
      expect(html).toContain(text);
    }
  });
});
