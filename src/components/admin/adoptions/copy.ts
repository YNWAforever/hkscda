import { defineAdminCopy } from "../i18n/copy";
import { formatAdminNumber, pluralCount } from "../i18n/format";
import { localizedText } from "../i18n/localizedText";

/**
 * Copy for the adoption case list, the bulk assignment panel, the match panel and the
 * finalisation panel. The page titles, the filters and the table headings of the case list
 * are in `pageCopy/caseCopy.ts`.
 */

/** The selection controls the case list shows to administrators. */
export const caseSelectionCopy = defineAdminCopy({
  zh: {
    select: "選取",
    selectCase: (applicantName: string) => `選取 ${applicantName}`,
    selectThisCase: "選取此個案",
    selectPage: "選取本頁",
    selectAllMatching: "選取全部符合條件（最多 1000 筆）",
    clearSelection: "清除選取",
    showBulk: "批量指派",
    hideBulk: "收起批量指派",
    selectedCount: (count: number) => `已選取 ${count} 個個案`,
    lockingSelection: "正在固定選取範圍…",
    selectionHint: "勾選個案或使用下方選取按鈕，再預覽及套用分派。",
    lockedRowsStage: "請先選擇一個仍開放的待處理階段，才可勾選個案。",
    cannotSelect: "無法選取",
    filtersChanged: "篩選條件已變更；請重新選取",
    cannotLockSelection: "無法固定選取範圍",
  },
  en: {
    select: "Select",
    selectCase: (applicantName: string) => `Select ${applicantName}`,
    selectThisCase: "Select this case",
    selectPage: "Select this page",
    selectAllMatching: "Select all matching cases (up to 1,000)",
    clearSelection: "Clear selection",
    showBulk: "Bulk assign",
    hideBulk: "Hide bulk assign",
    selectedCount: (count: number) => (count === 1 ? "1 case selected" : `${count} cases selected`),
    lockingSelection: "Locking the selection...",
    selectionHint:
      "Tick cases or use the selection controls below, then preview and apply the assignment.",
    lockedRowsStage: "Choose an open pending stage before selecting cases.",
    cannotSelect: "Could not select the case. Try again.",
    filtersChanged: "The filters have changed. Select the cases again.",
    cannotLockSelection: "Could not lock the selection. Try again.",
  },
});

/** Bulk assignment of case owners. */
export const assignmentBulkCopy = defineAdminCopy({
  zh: {
    panelLabel: "領養個案批量分派",
    heading: "批量分派領養個案負責職員",
    intro:
      "只分派個案負責職員，不會批准領養、覆寫配對、發送通知或改變個案狀態。預覽有效 15 分鐘，套用時逐筆重新核對個案版本、階段、等待時間及職員權限。",
    assignee: "負責職員",
    chooseAssignee: "選擇已啟用的職員",
    usersLoadFailed: "無法載入職員名單，請重試。",
    minAgeDays: "最少等待日數",
    needStage: "請先選擇一個仍開放的待處理階段。",
    selectedCount: (count: number) => `已選 ${count} 筆（上限 1000）`,
    selectionPaused: "列表重新整理期間暫停選取。",
    noSelection: "請先在上方選取至少一個個案，才可建立分派預覽。",
    processing: "處理中…",
    preview: "建立分派預覽",
    reload: "重新讀取結果",
    unassigned: "未分派",
    reviewTitle: (assignee: string, count: number) => `負責職員：${assignee} · ${count} 筆`,
    savedOperationFailed: "未能讀取已保存的操作，請重新讀取結果。",
    reloadFailed: "未能讀取已保存的操作，請稍後重新讀取結果。",
    previewFailed: "無法建立預覽",
    applyFailed: "無法套用；請重新讀取結果",
  },
  en: {
    panelLabel: "Bulk assignment of adoption cases",
    heading: "Bulk assign case owners",
    intro:
      "This only assigns the case owner. It does not approve adoptions, override matches, send notifications or change case status. The preview is valid for 15 minutes, and each case is checked again when you apply (case version, stage, waiting time and staff permission).",
    assignee: "Case owner",
    chooseAssignee: "Choose an active staff member",
    usersLoadFailed: "Could not load the staff list. Try again.",
    minAgeDays: "Minimum waiting days",
    needStage: "Choose an open pending stage first.",
    selectedCount: (count: number) => `${formatAdminNumber(count, "en")} selected (maximum 1,000)`,
    selectionPaused: "Selection is paused while the list refreshes.",
    noSelection: "Select at least one case above before creating an assignment preview.",
    processing: "Processing...",
    preview: "Preview assignment",
    reload: "Reload result",
    unassigned: "Unassigned",
    reviewTitle: (assignee: string, count: number) =>
      `Case owner: ${assignee} · ${pluralCount(count, "case")}`,
    savedOperationFailed: "Could not load the saved operation. Select Reload result to try again.",
    reloadFailed: "Could not load the saved operation. Wait a moment, then select Reload result.",
    previewFailed: "Could not create the preview. Try again.",
    applyFailed: "Could not apply the assignment. Reload the result to check its state.",
  },
});

/** The matches of one case. */
export const matchPanelCopy = defineAdminCopy({
  zh: {
    title: "配對",
    recorded: (count: number) => `${formatAdminNumber(count, "zh")} 筆紀錄`,
    animal: "動物",
    loadingAnimals: "載入動物中...",
    chooseAnimal: "選擇動物",
    matchStatus: "配對狀態",
    chooseStatus: "選擇狀態",
    notes: "備註",
    optionalNote: "選填協調員備註",
    addMatch: "新增配對",
    status: "狀態",
    approved: "已批核",
    no: "否",
    noMatches: "尚未有配對",
    lockedFinalized: "此個案已完成領養，不能再新增或批核配對。",
    animalArchived: "此動物已封存，不能配對。動物清單已重新載入，請重新選擇。",
    animalStatuses: {
      available: "可領養",
      fostered: "暫託中",
    },
    animalOption: (name: string, nameEn: string | null, typeLabel: string, statusLabel: string) =>
      `${name}${nameEn ? ` / ${nameEn}` : ""} (${typeLabel} · ${statusLabel})`,
    earlyApprovalWarning: (status: string) =>
      `此個案目前仍在「${status}」階段，尚未記錄家訪。批核配對前，請確認已完成審核及家訪。`,
  },
  en: {
    title: "Matches",
    recorded: (count: number) => `${pluralCount(count, "match", "matches")} recorded`,
    animal: "Animal",
    loadingAnimals: "Loading animals...",
    chooseAnimal: "Choose animal",
    matchStatus: "Match status",
    chooseStatus: "Choose status",
    notes: "Notes",
    optionalNote: "Optional coordinator note",
    addMatch: "Add match",
    status: "Status",
    approved: "Approved",
    no: "No",
    noMatches: "No matches yet",
    lockedFinalized:
      "This case's adoption is finalised, so matches can no longer be added or approved.",
    animalArchived:
      "This animal is archived and cannot be matched. The animal list has been reloaded; choose again.",
    animalStatuses: {
      available: "Available",
      fostered: "Fostered",
    },
    animalOption: (name: string, nameEn: string | null, typeLabel: string, statusLabel: string) =>
      `${localizedText(name, nameEn, "en")} (${typeLabel} · ${statusLabel})`,
    earlyApprovalWarning: (status: string) =>
      `This case is still at “${status}” and no home visit is recorded. Make sure screening and the home visit are done before approving a match.`,
  },
});

/** Finalising an adoption. */
export const finalizationCopy = defineAdminCopy({
  zh: {
    title: "完成領養",
    subtitle: "需要已批核配對及已領養的最終結果。",
    completeRequired: "請完成必填的完成領養欄位。",
    caseNumber: "個案編號",
    approvalDate: "批核日期",
    pickupDate: "接領日期",
    adoptionFee: "領養費",
    recorded: "已記錄成功領養",
    missingApprovedMatch: "完成前請先建立一個已批核配對狀態的配對。",
    missingAdoptedOutcome: "完成前請建立一個 key 為 adopted 的啟用中最終結果狀態。",
    invalidOutcome: "成功領養完成紀錄需要使用已領養結果狀態。",
    approvedMatch: "已批核配對",
    chooseApprovedMatch: "選擇已批核配對",
    finalOutcome: "最終結果",
    chooseOutcome: "選擇結果",
    adoptionFeeHkd: "領養費 HKD",
    optional: "選填",
    finalize: "完成領養",
    fillRequired: "請填寫必填欄位。費用可輸入元及角分。",
    outcome: "結果",
    recordReturn: "記錄退回",
    returnConsequence: "動物會回復為可領養，領養紀錄會保留並標示為已退回。原因會記錄在個案歷史中。",
    returned: "已退回",
    returnedAt: "退回日期",
    returnReason: "退回原因",
    jointAdoption: "一起領養",
    jointRequest: (names: string) => `一起領養：${names}`,
    jointExplanation: "必須為兩隻動物分別批核配對，才能一併完成領養。",
    jointMissing: "兩隻動物各須有一個已批核配對。請核對下方動物的配對。",
    jointInvalid: "一起領養的動物資料有誤。請先核對申請，再完成領養。",
    jointFinalize: "一併完成兩隻動物的領養",
    jointConfirmation: (names: string) => `此操作會在同一個案為 ${names} 記錄兩宗領養。`,
    jointPlacements: "一起領養的紀錄",
    jointFee: "合計領養費 HKD",
    returnAnimal: (name: string) => `記錄 ${name} 退回`,
    returnAnimalConsequence: (name: string) =>
      `只有 ${name} 會回復為可領養。另一隻動物的領養紀錄不受影響。`,
    issues: {
      approvalDateInFuture: "批核日期不可遲於今天。",
      pickupBeforeApproval: "接領日期不可早於批核日期。",
      invalidFee: "領養費只可輸入數字，最多兩個小數位，例如 1200 或 1200.50。",
    },
    confirmTitle: "完成此領養？",
    confirmConsequence: (animal: string, caseNumber: string) =>
      `會為 ${animal} 記錄成功領養（個案編號 ${caseNumber}），動物狀態會改為已領養，個案狀態不能再更改。如有需要，之後只可記錄退回。`,
    earlyStageWarning: (status: string) =>
      `此個案目前仍在「${status}」階段，尚未記錄家訪。請確認已完成審核及家訪。`,
    sentenceGap: "",
  },
  en: {
    title: "Finalisation",
    subtitle: "Requires an approved match and an adopted final outcome.",
    completeRequired: "Complete the required finalisation fields.",
    caseNumber: "Case number",
    approvalDate: "Approval date",
    pickupDate: "Pickup date",
    adoptionFee: "Adoption fee",
    recorded: "Successful adoption recorded",
    missingApprovedMatch: "Create a match with an approved match status before finalising.",
    missingAdoptedOutcome:
      "Create an active final outcome status with the key adopted before finalising.",
    invalidOutcome: "A successful adoption needs the adopted outcome status.",
    approvedMatch: "Approved match",
    chooseApprovedMatch: "Choose approved match",
    finalOutcome: "Final outcome",
    chooseOutcome: "Choose outcome",
    adoptionFeeHkd: "Adoption fee (HK$)",
    optional: "Optional",
    finalize: "Finalise adoption",
    fillRequired: "Fill in the required fields. Enter the fee in dollars and cents.",
    outcome: "Outcome",
    recordReturn: "Record return",
    returnConsequence:
      "The animal becomes available again. The adoption record stays and is marked as returned. The reason is saved in the case history.",
    returned: "Returned",
    returnedAt: "Return date",
    returnReason: "Return reason",
    jointAdoption: "Joint adoption",
    jointRequest: (names: string) => `Joint adoption: ${names}`,
    jointExplanation: "Approve a separate match for each animal before finalising both together.",
    jointMissing: "Each animal needs one approved match. Check both animals’ matches below.",
    jointInvalid:
      "The animals in this joint adoption could not be verified. Check the application before finalising.",
    jointFinalize: "Finalise both animals’ adoption",
    jointConfirmation: (names: string) =>
      `This records two placements on the same case for ${names}.`,
    jointPlacements: "Joint adoption placements",
    jointFee: "Total adoption fee (HK$)",
    returnAnimal: (name: string) => `Record ${name}’s return`,
    returnAnimalConsequence: (name: string) =>
      `Only ${name} becomes available again. The other animal’s placement stays as recorded.`,
    issues: {
      approvalDateInFuture: "The approval date cannot be later than today.",
      pickupBeforeApproval: "The pickup date cannot be before the approval date.",
      invalidFee:
        "Enter the fee as a number with up to two decimal places, such as 1200 or 1200.50.",
    },
    confirmTitle: "Finalise this adoption?",
    confirmConsequence: (animal: string, caseNumber: string) =>
      `This records a successful adoption of ${animal} (case number ${caseNumber}). The animal becomes adopted and the case status can no longer change. Afterwards you can only record a return.`,
    earlyStageWarning: (status: string) =>
      `This case is still at “${status}” and no home visit is recorded. Make sure screening and the home visit are done.`,
    sentenceGap: " ",
  },
});
