import { defineAdminCopy } from "../i18n/copy";

export const activityCopy = defineAdminCopy({
  zh: {
    actions: {
      "adoption_case.assessment_save": "儲存評估並更新階段",
      "adoption_case.status_change": "更新個案階段",
      "adoption_case.create": "建立個案",
      "animal_match.create": "新增配對",
      "animal_match.update": "更新配對",
      "coordinator_task.create": "新增跟進",
      "coordinator_task.update": "更新跟進",
      "coordinator_task.complete": "完成跟進",
      "coordinator_task.cancel": "取消跟進",
      "successful_adoption.finalize": "記錄成功領養",
      "adopter_profile.update": "更新領養人資料",
      "payment.reconcile": "確認付款",
      "editorial.review": "審閱內容",
      "content_item.update": "更新內容",
      "content_item.publish": "發布內容",
      "animal.update": "更新動物資料",
      "volunteer_profile.update": "更新義工資料",
      "admin_user.update": "更新管理員權限",
      "admin_work_deferral.set": "延後今日提醒",
      "admin_work_deferral.cleared": "恢復今日提醒",
    },
  },
  en: {
    actions: {
      "adoption_case.assessment_save": "Saved assessment and updated stage",
      "adoption_case.status_change": "Changed case stage",
      "adoption_case.create": "Created a case",
      "animal_match.create": "Added a match",
      "animal_match.update": "Updated a match",
      "coordinator_task.create": "Added a follow-up",
      "coordinator_task.update": "Updated a follow-up",
      "coordinator_task.complete": "Completed a follow-up",
      "coordinator_task.cancel": "Cancelled a follow-up",
      "successful_adoption.finalize": "Recorded an adoption",
      "adopter_profile.update": "Updated adopter details",
      "payment.reconcile": "Reconciled a payment",
      "editorial.review": "Reviewed content",
      "content_item.update": "Updated content",
      "content_item.publish": "Published content",
      "animal.update": "Updated animal details",
      "volunteer_profile.update": "Updated volunteer details",
      "admin_user.update": "Updated admin access",
      "admin_work_deferral.set": "Deferred a Today reminder",
      "admin_work_deferral.cleared": "Restored a Today reminder",
    },
  },
});

type ActivityCopyHalf = (typeof activityCopy)["zh"];

export function activityActionText(copy: ActivityCopyHalf, action: string) {
  const actions = copy.actions as Record<string, string>;
  return actions[action] ?? action.replace(/[._]/g, " ");
}
