import { defineAdminCopy } from "./i18n/copy";

/** Messages for public-profile validation and age calculated from a birth date. */
export const animalProfileCopy = defineAdminCopy({
  zh: {
    errors: {
      summary: (count: number) => `公開資料有 ${count} 個欄位需要修正，請按指示修改後再儲存。`,
      tooLong: (label: string, limit: number, length: number) =>
        `${label}最多 ${limit} 字（目前 ${length} 字）。`,
      contactDetails: (label: string) => `${label}不可包含網址、電郵、電話或 < > 符號。`,
      invalidDate: (label: string) => `${label}不是有效日期。`,
      futureDate: (label: string) => `${label}不可晚於今天。`,
      invalidReference: (label: string) =>
        `${label}格式不正確，請只使用英文字母、數字、空格或 ( ) . / - 。`,
      invalidText: (label: string) => `${label}不符合公開資料規則，請修改後再儲存。`,
    },
    age: {
      unit: "單位",
      months: "個月",
      years: "歲",
      legacy: "這是舊有的年齡記錄。請核對含糊的單位；清空此欄可改用數字及單位。",
      required: "請填寫年齡，或填寫出生日期讓系統按出生日期計算。",
      derived: (age: string) => `按出生日期計算：${age}`,
      derivedWins: "已填寫出生日期，公開頁面會顯示按出生日期計算的年齡，不會顯示估計年齡。",
      conflict: (typed: string, derived: string) =>
        `估計年齡（${typed}）與出生日期不符。公開頁面會顯示按出生日期計算的 ${derived}；請更正估計年齡或出生日期，或清空估計年齡。`,
    },
  },
  en: {
    errors: {
      summary: (count: number) =>
        `Public information has ${count} ${count === 1 ? "field" : "fields"} to fix. Follow each message, then save again.`,
      tooLong: (label: string, limit: number, length: number) =>
        `${label} is limited to ${limit} characters (currently ${length}).`,
      contactDetails: (label: string) =>
        `${label} cannot contain web addresses, email addresses, phone numbers or < > symbols.`,
      invalidDate: (label: string) => `${label} is not a valid date.`,
      futureDate: (label: string) => `${label} cannot be later than today.`,
      invalidReference: (label: string) =>
        `${label} is not valid. Use letters, numbers, spaces or ( ) . / - only.`,
      invalidText: (label: string) =>
        `${label} breaks the public information rules. Edit it, then save again.`,
    },
    age: {
      unit: "Age unit",
      months: "Months",
      years: "Years",
      legacy:
        "Check the units in this older entry. Clear it to enter a number and select months or years.",
      required: "Enter an age, or enter a date of birth so the system can work it out.",
      derived: (age: string) => `Worked out from the date of birth: ${age}`,
      derivedWins:
        "A date of birth is recorded, so the public page shows the age worked out from it, not the estimated age.",
      conflict: (typed: string, derived: string) =>
        `The estimated age (${typed}) doesn't match the date of birth. The public page shows ${derived}, worked out from the date of birth. Correct the estimated age or the date of birth, or clear the estimated age.`,
    },
  },
});
