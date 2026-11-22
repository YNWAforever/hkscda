import { TaskPageHeader } from "../TaskPageHeader";
import { Link } from "@tanstack/react-router";
import { Loader2, ReceiptText } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { centsToHkd } from "../../../lib/donations/domain";
import {
  clearDraft,
  readDraft,
  writeDraft,
  type DraftReadResult,
} from "../../../lib/forms/localDraft";
import {
  SPONSORSHIP_PLEDGE_DRAFT_STORAGE_KEY,
  pickSponsorshipDraftData,
} from "../../../lib/sponsorship/draft";
import {
  SPONSORSHIP_TIER_AMOUNTS_CENTS,
  MAX_PROOF_BYTES,
  PROOF_MIME_TYPES,
  isIsoDate,
} from "../../../lib/sponsorship/schemas";
import type {
  SponsorshipLanguage as Language,
  SponsorshipTermsAvailability,
} from "../../../lib/sponsorship/terms.functions";
import { TurnstileWidget, turnstileEnabled } from "../TurnstileWidget";
import { useShortlist } from "../ShortlistContext";
import { createPledgeSubmissionAttempt, ProofUploadRequestError } from "./pledgeProofUpload";
import { SponsorshipAvailabilityNotice } from "./SponsorshipAvailability";

type MonthlyTier = "100" | "300" | "500" | "custom";
type PaymentMethod = "fps" | "bank_transfer" | "payme" | "paypal" | "give_asia";

const copy = {
  "zh-HK": {
    pledgeEyebrow: "動物助養",
    pledgeTitle: "確認助養承諾",
    empty: "尚未選擇助養動物",
    emptyHint: "先在助養區揀選想支持的動物，再回到這裏確認每月助養金額。",
    browseSponsors: "瀏覽助養動物",
    backToSponsors: "返回助養區",
    tierTitle: "每月助養金額",
    customAmount: "自訂金額",
    contactTitle: "聯絡資料",
    name: "姓名",
    email: "電郵",
    phone: "電話（選填）",
    proofTitle: "付款證明（選填，可稍後補交）",
    proofSkip: "稍後按核實安排付款",
    proofUploaded: "已付款，上載證明",
    proofFile: "付款證明圖片或 PDF",
    draftAvailable: "此裝置有未完成草稿；恢復前請先確認。相片、同意及付款證明須重新提供。",
    draftInvalid: "舊草稿已過期、格式不符或本機儲存不可用；請清除後重新開始。",
    restoreDraft: "恢復草稿並繼續儲存",
    clearDraft: "清除草稿並重新開始",
    saveDraft: "在此裝置保存草稿",
    saveDraftHint: "在此裝置保存草稿（7 日後自動清除）",
    amountPeriod: "每月",
    termsUnavailable: "助養條款尚未發佈或暫時無法讀取，現時不能提交承諾。請稍後再試。",
    termsChanged: "條款已有更新。請閱讀最新版本並重新確認；您的表格資料已保留。",
    proofRequired: "請提供付款金額、有效日期及付款證明檔案。",
    invalidInput: "請檢查表格資料並修正標示的欄位。",
    tooLarge: "請縮小檔案或聯絡職員；表格資料已保留。",
    rateLimited: "提交次數過多。請稍後再試，表格資料已保留。",
    networkError: "連線中斷。請檢查網絡後重試，毋須重新填寫。",
    method: "付款方式",
    reference: "付款參考",
    amount: "付款金額",
    date: "付款日期",
    notes: "備註（選填）",
    emailConsent: "我同意以電郵接收助養確認及通知",
    whatsappConsent: "我同意以 WhatsApp 接收助養相關通知",
    submit: "確認助養承諾",
    processing: "處理中",
    verifyRequired: "請先完成人機驗證",
    submitError: "暫時未能建立助養承諾，請稍後再試。",
    retryConflict:
      "這次助養承諾已按原有資料提交。請先查看確認電郵中的狀態連結，再決定是否建立新承諾。",
    successTitle: "多謝您的助養承諾！",
    successRef: "參考編號",
    viewStatus: "查看助養狀態",
  },
  en: {
    pledgeEyebrow: "Animal Sponsorship",
    pledgeTitle: "Confirm Your Sponsorship Pledge",
    empty: "You have not selected any sponsor animals yet.",
    emptyHint:
      "Choose the animals you would like to support first, then come back to confirm a monthly amount.",
    browseSponsors: "Browse sponsor animals",
    backToSponsors: "Back to sponsorship",
    tierTitle: "Monthly sponsorship amount",
    customAmount: "Custom amount",
    contactTitle: "Contact details",
    name: "Name",
    email: "Email",
    phone: "Phone (optional)",
    proofTitle: "Payment proof (optional, can be provided later)",
    proofSkip: "Pay later after confirming arrangements",
    proofUploaded: "Already paid; upload proof",
    proofFile: "Payment proof image or PDF",
    draftAvailable:
      "There is an unfinished draft on this device. Review it before restoring. You’ll need to provide consent and any payment proof again.",
    draftInvalid: "The previous draft has expired or cannot be read. Clear it to start again.",
    restoreDraft: "Restore draft and keep saving",
    clearDraft: "Clear draft and start again",
    saveDraft: "Save a draft on this device",
    saveDraftHint: "Save a draft on this device (expires after 7 days)",
    amountPeriod: "per month",
    termsUnavailable:
      "Approved sponsorship terms are not published or cannot be loaded. Submission is unavailable.",
    termsChanged:
      "The terms have changed. Please read and agree to the current version; your form is preserved.",
    proofRequired: "Provide the payment amount, valid date, and proof file.",
    invalidInput: "Please correct the highlighted form fields.",
    tooLarge: "Reduce the file size or contact staff; your form is preserved.",
    rateLimited: "Too many attempts. Please wait and retry; your form is preserved.",
    networkError: "Connection lost. Check your network and retry without re-entering your details.",
    method: "Payment method",
    reference: "Payment reference",
    amount: "Payment amount",
    date: "Payment date",
    notes: "Notes (optional)",
    emailConsent: "I agree to receive sponsorship confirmation and updates by email",
    whatsappConsent: "I agree to receive sponsorship updates by WhatsApp",
    submit: "Confirm sponsorship pledge",
    processing: "Processing",
    verifyRequired: "Please complete the verification first.",
    submitError: "Sponsorship pledge could not be created. Please try again later.",
    retryConflict:
      "This pledge was already submitted with the original details. Check the status link in your confirmation email before starting a new pledge.",
    successTitle: "Thank you for your sponsorship pledge!",
    successRef: "Reference",
    viewStatus: "View sponsorship status",
  },
} satisfies Record<Language, Record<string, string>>;

const tiers: MonthlyTier[] = ["100", "300", "500", "custom"];
const paymentMethods: { value: PaymentMethod; zh: string; en: string }[] = [
  { value: "fps", zh: "轉數快 FPS", en: "FPS" },
  { value: "bank_transfer", zh: "銀行轉帳", en: "Bank Transfer" },
  { value: "payme", zh: "PayMe", en: "PayMe" },
  { value: "paypal", zh: "PayPal", en: "PayPal" },
  { value: "give_asia", zh: "Give.asia", en: "Give.asia" },
];

type SubmitResult = { pledgeId: string; reference: string; statusUrl: string };

export function PledgeWizard({
  initialAvailability,
  loadAvailability,
  initialLanguage = initialAvailability.status === "loaded" &&
  !initialAvailability.terms["zh-HK"] &&
  initialAvailability.terms.en
    ? "en"
    : "zh-HK",
}: {
  initialAvailability: SponsorshipTermsAvailability;
  loadAvailability: () => Promise<SponsorshipTermsAvailability>;
  initialLanguage?: Language;
}) {
  const { items, clearIntent } = useShortlist();
  const sponsorshipItems = useMemo(
    () =>
      [...items]
        .filter((item) => item.intent === "sponsorship")
        .sort((left, right) => left.rank - right.rank),
    [items],
  );

  const [language, setLanguage] = useState(initialLanguage);
  const t = copy[language];

  const [monthlyTier, setMonthlyTier] = useState<MonthlyTier>("300");
  const [customAmount, setCustomAmount] = useState("");
  const [supporterName, setSupporterName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");

  const [saveOnDevice, setSaveOnDevice] = useState(false);
  const [draftOffer, setDraftOffer] = useState<DraftReadResult<Record<string, unknown>> | null>(
    null,
  );

  useEffect(() => {
    try {
      const found = readDraft<Record<string, unknown>>(
        window.localStorage,
        SPONSORSHIP_PLEDGE_DRAFT_STORAGE_KEY,
      );
      setDraftOffer(found.state === "none" ? null : found);
    } catch {
      setDraftOffer({ state: "invalid" });
    }
  }, []);

  const [emailConsent, setEmailConsent] = useState(true);
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [paymentChoice, setPaymentChoice] = useState<"later" | "proof_uploaded">("later");
  const includeProof = paymentChoice === "proof_uploaded";
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofMethod, setProofMethod] = useState<PaymentMethod>("fps");
  const [proofReference, setProofReference] = useState("");
  const [proofAmount, setProofAmount] = useState("");
  const [proofDate, setProofDate] = useState("");
  const [agreedVersion, setAgreedVersion] = useState<string | null>(null);
  const [refreshedAvailability, setRefreshedAvailability] = useState<{
    initial: SponsorshipTermsAvailability;
    result: SponsorshipTermsAvailability;
  } | null>(null);
  const availability =
    refreshedAvailability?.initial === initialAvailability
      ? refreshedAvailability.result
      : initialAvailability;
  const [termsLoading, setTermsLoading] = useState(false);
  const terms = availability.status === "loaded" ? availability.terms[language] : null;
  const termsAgreed = Boolean(terms && agreedVersion === `${language}:${terms.version}`);
  const [proofErrors, setProofErrors] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Array<{ field: string; reason: string }>>([]);

  async function refreshTerms() {
    setTermsLoading(true);
    setAgreedVersion(null);
    try {
      const result = await loadAvailability();
      setRefreshedAvailability({ initial: initialAvailability, result });
      return result;
    } catch {
      const result = { status: "error" } as const;
      setRefreshedAvailability({ initial: initialAvailability, result });
      return result;
    } finally {
      setTermsLoading(false);
    }
  }

  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorSummaryRef.current?.focus();
  }, [error]);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const submissionAttempt = useRef(createPledgeSubmissionAttempt());

  useEffect(() => {
    if (!saveOnDevice || result || draftOffer) return;
    const timer = window.setTimeout(() => {
      try {
        writeDraft(
          window.localStorage,
          SPONSORSHIP_PLEDGE_DRAFT_STORAGE_KEY,
          pickSponsorshipDraftData({
            monthlyTier,
            customAmount,
            supporterName,
            email,
            phone,
            notes,
          }),
          0,
        );
      } catch {
        // Storage access is optional; the form remains usable.
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    saveOnDevice,
    draftOffer,
    result,
    monthlyTier,
    customAmount,
    supporterName,
    email,
    phone,
    notes,
  ]);

  function clearSavedDraft() {
    try {
      clearDraft(window.localStorage, SPONSORSHIP_PLEDGE_DRAFT_STORAGE_KEY);
    } catch {
      /* Storage unavailable. */
    }
    setDraftOffer(null);
    setSaveOnDevice(false);
  }

  function restoreSavedDraft() {
    if (draftOffer?.state !== "available") return;
    const draft = pickSponsorshipDraftData(draftOffer.draft.data);
    if (typeof draft.monthlyTier === "string") setMonthlyTier(draft.monthlyTier as MonthlyTier);
    if (typeof draft.customAmount === "string") setCustomAmount(draft.customAmount);
    if (typeof draft.supporterName === "string") setSupporterName(draft.supporterName);
    if (typeof draft.email === "string") setEmail(draft.email);
    if (typeof draft.phone === "string") setPhone(draft.phone);
    if (typeof draft.notes === "string") setNotes(draft.notes);
    setDraftOffer(null);
    setSaveOnDevice(true);
  }

  const amountCents =
    monthlyTier === "custom"
      ? Math.round((Number(customAmount) || 0) * 100)
      : SPONSORSHIP_TIER_AMOUNTS_CENTS[monthlyTier];

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setProofErrors({});
    setFieldErrors([]);
    if (termsLoading || loading || !terms || !termsAgreed) {
      setError(t.termsUnavailable);
      return;
    }
    if (includeProof) {
      const invalid: Record<string, string> = {};
      const cents = Math.round(Number(proofAmount) * 100);
      if (!Number.isFinite(cents) || cents <= 0) invalid.amount = t.proofRequired;
      if (!isIsoDate(proofDate)) invalid.date = t.proofRequired;
      if (
        !proofFile ||
        proofFile.size <= 0 ||
        proofFile.size > MAX_PROOF_BYTES ||
        !PROOF_MIME_TYPES.some((mime) => mime === proofFile.type)
      )
        invalid.file = t.proofRequired;
      if (Object.keys(invalid).length) {
        setProofErrors(invalid);
        setError(t.proofRequired);
        return;
      }
    }
    if (turnstileEnabled && !turnstileToken) {
      setError(t.verifyRequired);
      return;
    }

    setLoading(true);
    setTurnstileToken(null);
    try {
      const payload: Record<string, unknown> = {
        language,
        monthlyTier,
        animalPreferences: sponsorshipItems.map((item) => ({
          rank: item.rank,
          animalId: item.id,
          animalName: item.name,
          animalType: item.animalType,
        })),
        contact: { supporterName, email, phone: phone || undefined },
        consents: { email: emailConsent, whatsapp: whatsappConsent },
        notes: notes || undefined,
        terms: { agreed: termsAgreed, version: terms.version },
      };
      if (monthlyTier === "custom") payload.customAmountCents = amountCents;
      if (includeProof && proofFile) {
        payload.proofMetadata = {
          paymentMethod: proofMethod,
          reference: proofReference || undefined,
          amountCents: Math.round((Number(proofAmount) || 0) * 100),
          paymentDate: proofDate,
        };
      }

      const {
        pledgeId,
        statusToken,
        proof: uploadedProofReference,
      } = await submissionAttempt.current.resolve(includeProof, proofFile, turnstileToken);

      const response = await fetch("/api/sponsorships/pledges", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          payload,
          pledgeId,
          statusToken,
          proof: uploadedProofReference,
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });
      if (response.status === 409) {
        const details = (await response.json().catch(() => ({}))) as { code?: string };
        if (details.code === "TERMS_CHANGED") {
          await refreshTerms();
          setError(t.termsChanged);
        } else setError(t.retryConflict);
        return;
      }
      if (response.status === 400) {
        const details = (await response.json().catch(() => ({}))) as {
          fields?: Array<{ field: string; reason: string }>;
        };
        setFieldErrors(Array.isArray(details.fields) ? details.fields : []);
        setError(t.invalidInput);
        return;
      }
      if (response.status === 413) {
        setError(t.tooLarge);
        return;
      }
      if (response.status === 429) {
        setError(t.rateLimited);
        return;
      }
      if (response.status === 503) {
        await refreshTerms();
        setError(t.submitError);
        return;
      }
      if (!response.ok) throw new Error("Sponsorship pledge request failed");
      const data = (await response.json()) as SubmitResult;

      try {
        clearDraft(window.localStorage, SPONSORSHIP_PLEDGE_DRAFT_STORAGE_KEY);
      } catch {
        // Ignore draft cleanup failure; the pledge already succeeded.
      }
      clearIntent("sponsorship");
      submissionAttempt.current.reset();
      setResult(data);
    } catch (submitError) {
      console.error(submitError);
      setError(
        submitError instanceof ProofUploadRequestError && submitError.status === 413
          ? t.tooLarge
          : submitError instanceof ProofUploadRequestError && submitError.status === 429
            ? t.rateLimited
            : submitError instanceof TypeError
              ? t.networkError
              : t.submitError,
      );
    } finally {
      if (turnstileEnabled) setTurnstileResetKey((key) => key + 1);
      setLoading(false);
    }
  }

  const languagePicker = (
    <div className="mb-4 flex justify-end">
      <div className="inline-flex rounded-full border border-[var(--color-border)] p-1 text-xs font-bold">
        {(["zh-HK", "en"] as const).map((lang) => (
          <button
            key={lang}
            type="button"
            lang={lang}
            aria-pressed={language === lang}
            disabled={loading}
            onClick={() => {
              if (language === lang) return;
              setLanguage(lang);
              setAgreedVersion(null);
              setError(null);
            }}
            className={`rounded-full px-3 py-1.5 ${
              language === lang
                ? "bg-[var(--color-primary)] text-[var(--color-text-inverse)]"
                : "text-[var(--color-text-muted)]"
            }`}
          >
            {lang === "zh-HK" ? "繁體中文" : "English"}
          </button>
        ))}
      </div>
    </div>
  );

  if (terms && !termsLoading && sponsorshipItems.length === 0 && !result) {
    return (
      <main lang={language} className="max-w-2xl mx-auto px-4 py-16 text-center">
        {languagePicker}
        <TaskPageHeader kicker={t.pledgeEyebrow} title={t.empty} align="center">
          <p>{t.emptyHint}</p>
        </TaskPageHeader>
        <Link to="/sponsors" className="btn-primary min-h-11 px-6">
          {t.browseSponsors}
        </Link>
      </main>
    );
  }

  if (result) {
    return (
      <main lang={language} className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <ReceiptText className="h-10 w-10 mx-auto text-[var(--color-primary)]" />
        <h1 className="font-display text-2xl font-bold">{t.successTitle}</h1>
        <p className="text-sm text-[var(--color-text-muted)]">
          {t.successRef}: <strong>{result.reference}</strong>
        </p>
        <p className="text-sm">
          {language === "zh-HK"
            ? `整份承諾每月總額：${centsToHkd(amountCents)}；偏好須由職員確認。`
            : `Total monthly pledge: ${centsToHkd(amountCents)}; staff will confirm preferences.`}
        </p>
        <p className="text-sm">
          {language === "zh-HK"
            ? "首月及其後每月支持按職員核實安排處理，不會自動扣款。更改或停止請附參考編號電郵 info@hkscda.com。"
            : "Staff will confirm first and later monthly payments; no automatic charge. Email info@hkscda.com with your reference to change or stop."}
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <a href={result.statusUrl} className="btn-primary min-h-11 px-6">
            {t.viewStatus}
          </a>
          <Link to="/sponsors" className="btn-secondary min-h-11 px-6">
            {t.backToSponsors}
          </Link>
        </div>
      </main>
    );
  }

  if (termsLoading || !terms) {
    const state = termsLoading
      ? "loading"
      : availability.status === "error"
        ? "error"
        : "unavailable";
    return (
      <main lang={language} className="mx-auto max-w-2xl px-4 py-8">
        {languagePicker}
        <TaskPageHeader kicker={t.pledgeEyebrow} title={t.pledgeTitle} />
        <SponsorshipAvailabilityNotice
          language={language}
          state={state}
          onRetry={() => void refreshTerms()}
        />
      </main>
    );
  }

  return (
    <main lang={language} className="max-w-2xl mx-auto px-4 py-8">
      {languagePicker}
      <TaskPageHeader kicker={t.pledgeEyebrow} title={t.pledgeTitle} />
      {error && (
        <div
          ref={errorSummaryRef}
          role="alert"
          className="mb-5 rounded-md border border-[var(--color-error)] p-4 text-sm font-bold text-[var(--color-error)]"
          tabIndex={-1}
        >
          <p>{error}</p>
          {(Object.keys(proofErrors).length > 0 || fieldErrors.length > 0) && (
            <ul className="mt-2 list-disc pl-5">
              {Object.keys(proofErrors).map((field) => (
                <li key={field}>
                  <a className="underline" href={`#pledge-proof-${field}`}>
                    {field}
                  </a>
                </li>
              ))}
              {fieldErrors.map(({ field, reason }, index) => (
                <li key={`${field}-${index}`}>
                  {field}: {reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-soft"
      >
        <section className="space-y-2 rounded-md border border-[var(--color-border)] p-3 text-sm">
          {draftOffer && (
            <div role="status" className="space-y-2">
              <p>{draftOffer.state === "available" ? t.draftAvailable : t.draftInvalid}</p>
              {draftOffer.state === "available" && (
                <button type="button" className="btn-secondary" onClick={restoreSavedDraft}>
                  {t.restoreDraft}
                </button>
              )}
              <button type="button" className="underline" onClick={clearSavedDraft}>
                {t.clearDraft}
              </button>
            </div>
          )}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              aria-label={t.saveDraft}
              checked={saveOnDevice}
              disabled={Boolean(draftOffer)}
              onChange={(event) => {
                if (event.target.checked) setSaveOnDevice(true);
                else clearSavedDraft();
              }}
            />
            <span>{t.saveDraftHint}</span>
          </label>
        </section>

        <ul className="space-y-2">
          {sponsorshipItems.map((item) => (
            <li key={item.id} className="text-sm text-[var(--color-panel)]">
              {item.rank}. {item.name}
            </li>
          ))}
        </ul>

        <fieldset className="space-y-3">
          <legend className="text-sm font-bold">{t.tierTitle}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {tiers.map((tier) => (
              <button
                key={tier}
                type="button"
                aria-pressed={monthlyTier === tier}
                onClick={() => setMonthlyTier(tier)}
                className={`rounded-full border px-4 py-3 text-sm font-bold ${
                  monthlyTier === tier
                    ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                    : "border-[var(--color-border)] bg-white"
                }`}
              >
                {tier === "custom" ? t.customAmount : `HK$${tier}`}
              </button>
            ))}
          </div>
          {monthlyTier === "custom" && (
            <input
              id="pledge-custom-amount"
              aria-invalid={fieldErrors.some((error) => error.field === "customAmountCents")}
              aria-describedby={undefined}
              aria-label={t.customAmount}
              type="number"
              min="10"
              value={customAmount}
              onChange={(event) => setCustomAmount(event.target.value)}
              className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
              placeholder="HK$"
            />
          )}
          <p className="text-xs text-[var(--color-text-muted)]">
            {centsToHkd(amountCents)} {t.amountPeriod}
          </p>
        </fieldset>

        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="col-span-full text-sm font-bold">{t.contactTitle}</legend>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
              {t.name}
            </span>
            <input
              id="pledge-supporter-name"
              aria-invalid={fieldErrors.some((error) => error.field === "contact.supporterName")}
              aria-describedby={undefined}
              required
              value={supporterName}
              onChange={(event) => setSupporterName(event.target.value)}
              className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
              {t.email}
            </span>
            <input
              id="pledge-email"
              aria-invalid={fieldErrors.some((error) => error.field === "contact.email")}
              aria-describedby={undefined}
              required
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
              {t.phone}
            </span>
            <input
              id="pledge-phone"
              aria-invalid={fieldErrors.some((error) => error.field === "contact.phone")}
              aria-describedby={undefined}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
            />
          </label>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-bold">
            {language === "zh-HK" ? "付款安排" : "Payment choice"}
          </legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              id="pledge-payment-later"
              type="radio"
              name="pledge-payment-choice"
              checked={paymentChoice === "later"}
              onChange={() => {
                setPaymentChoice("later");
                setProofErrors({});
              }}
            />
            {t.proofSkip}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              id="pledge-payment-proof"
              type="radio"
              name="pledge-payment-choice"
              checked={includeProof}
              onChange={() => setPaymentChoice("proof_uploaded")}
            />
            {t.proofUploaded}
          </label>
          {includeProof && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
                  {t.method}
                </span>
                <select
                  id="pledge-proof-method"
                  aria-invalid={false}
                  aria-describedby={undefined}
                  value={proofMethod}
                  onChange={(event) => setProofMethod(event.target.value as PaymentMethod)}
                  className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
                >
                  {paymentMethods.map((m) => (
                    <option key={m.value} value={m.value}>
                      {language === "zh-HK" ? m.zh : m.en}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
                  {t.reference}
                </span>
                <input
                  id="pledge-proof-reference"
                  aria-invalid={false}
                  aria-describedby={undefined}
                  value={proofReference}
                  onChange={(event) => setProofReference(event.target.value)}
                  className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
                  {t.amount}
                </span>
                <input
                  id="pledge-proof-amount"
                  aria-invalid={Boolean(proofErrors.amount)}
                  aria-describedby={proofErrors.amount ? "pledge-proof-amount-error" : undefined}
                  type="number"
                  min="1"
                  value={proofAmount}
                  onChange={(event) => setProofAmount(event.target.value)}
                  className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
                  {t.date}
                </span>
                <input
                  id="pledge-proof-date"
                  aria-invalid={Boolean(proofErrors.date)}
                  aria-describedby={proofErrors.date ? "pledge-proof-date-error" : undefined}
                  type="date"
                  value={proofDate}
                  onChange={(event) => setProofDate(event.target.value)}
                  className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
                />
              </label>
              {proofErrors.amount && (
                <p id="pledge-proof-amount-error" className="text-sm text-[var(--color-error)]">
                  {proofErrors.amount}
                </p>
              )}
              {proofErrors.date && (
                <p id="pledge-proof-date-error" className="text-sm text-[var(--color-error)]">
                  {proofErrors.date}
                </p>
              )}
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
                  {t.proofFile}
                </span>
                <input
                  id="pledge-proof-file"
                  aria-invalid={Boolean(proofErrors.file)}
                  aria-describedby={proofErrors.file ? "pledge-proof-file-error" : undefined}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(event) => setProofFile(event.target.files?.[0] ?? null)}
                  className="w-full text-sm"
                />
              </label>
              {proofErrors.file && (
                <p id="pledge-proof-file-error" className="text-sm text-[var(--color-error)]">
                  {proofErrors.file}
                </p>
              )}
            </div>
          )}
        </fieldset>

        <label className="block">
          <span className="mb-1 block text-xs font-bold text-[var(--color-text-muted)]">
            {t.notes}
          </span>
          <textarea
            id="pledge-notes"
            aria-invalid={false}
            aria-describedby={undefined}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
            rows={2}
          />
        </label>

        <fieldset className="space-y-3 rounded-md bg-[var(--color-surface-offset)] p-4">
          <legend className="text-sm font-bold">
            {language === "zh-HK" ? "同意事項及條款" : "Consent and terms"}
          </legend>
          <label className="flex items-start gap-3 text-sm">
            <input
              id="pledge-email-consent"
              aria-invalid={false}
              aria-describedby={undefined}
              type="checkbox"
              checked={emailConsent}
              onChange={(event) => setEmailConsent(event.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
            />
            <span>{t.emailConsent}</span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input
              id="pledge-whatsapp-consent"
              aria-invalid={false}
              aria-describedby={undefined}
              type="checkbox"
              checked={whatsappConsent}
              onChange={(event) => setWhatsappConsent(event.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
            />
            <span>{t.whatsappConsent}</span>
          </label>
          <p className="text-sm">
            <a
              href={terms.documentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              {language === "zh-HK" ? "閱讀已發佈助養條款" : "Read published sponsorship terms"}:{" "}
              {terms.title}
            </a>{" "}
            · {language === "zh-HK" ? "版本" : "Version"}{" "}
            <span title={terms.version}>{terms.version.slice(0, 12)}…</span> ·{" "}
            {new Date(terms.documentDate).toLocaleDateString(language, {
              timeZone: "Asia/Hong_Kong",
            })}
          </p>
          <label className="flex items-start gap-3 text-sm">
            <input
              id="pledge-terms"
              aria-invalid={false}
              aria-describedby={undefined}
              required
              type="checkbox"
              checked={termsAgreed}
              onChange={(event) =>
                setAgreedVersion(event.target.checked ? `${language}:${terms.version}` : null)
              }
              className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
            />
            <span>{language === "zh-HK" ? "我同意條款及細則" : "I agree to the terms"}</span>
          </label>
        </fieldset>

        <section
          aria-label={language === "zh-HK" ? "助養承諾摘要" : "Sponsorship commitment summary"}
          className="space-y-2 rounded-md border border-[var(--color-border)] p-4 text-sm"
        >
          <h2 className="text-xl font-bold">
            {language === "zh-HK" ? "提交前確認" : "Before you submit"}
          </h2>
          <p>
            {language === "zh-HK"
              ? "整份助養承諾每月總額："
              : "Total monthly pledge for all preferences: "}
            <strong>{centsToHkd(amountCents)}</strong>
          </p>
          <p>
            {language === "zh-HK"
              ? `已選 ${sponsorshipItems.length} 隻動物作偏好；排序只供職員參考，並非保證配對。`
              : `${sponsorshipItems.length} animal preference(s); staff will confirm the match. Ranking does not guarantee a match.`}
          </p>
          <p>
            {language === "zh-HK"
              ? "首月及其後每月支持均須按職員核實安排處理，本站不會自動扣款。"
              : "The first and following monthly payments require arrangements confirmed by staff. This site does not charge automatically."}
          </p>
          <p>
            {language === "zh-HK"
              ? "如要更改或停止承諾，請以參考編號電郵 info@hkscda.com 聯絡職員。"
              : "To change or stop a pledge, email info@hkscda.com with your reference."}
          </p>
        </section>

        <TurnstileWidget
          resetKey={turnstileResetKey}
          onVerify={setTurnstileToken}
          onExpire={() => setTurnstileToken(null)}
          language={language === "en" ? "en" : "zh-tw"}
        />

        <button
          type="submit"
          disabled={loading || !terms || !termsAgreed || (turnstileEnabled && !turnstileToken)}
          className="btn-primary w-full disabled:opacity-60"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {loading ? t.processing : t.submit}
        </button>
      </form>
    </main>
  );
}
