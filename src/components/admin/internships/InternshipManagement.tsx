import { TablePager } from "../TablePager";
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminIdentityQueryOptions } from "../../../lib/admin/pageAccess";
import { fetchAdminJson } from "../../../lib/admin/http";
import { REQUIRED_REASON_MAX } from "../../../lib/admin/requiredReason";
import { adminErrorMessage } from "../../../lib/admin/session";
import {
  internshipErrorCode,
  intakeSchema,
  shouldReloadAfterInternshipError,
} from "../../../lib/internships/service";
import type { InternshipApplication, IntakeBody } from "../../site/InternshipForm";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { INTERNSHIP_STATUS_KEYS, internshipCopy } from "./copy";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { formatAdminDateTime } from "../i18n/format";
import { LoadFailure } from "../LoadFailure";
import { openResolvedUrlInPendingWindow } from "../pendingWindow";
const SEARCH_DEBOUNCE_MS = 300;
const field = "block w-full rounded border border-[var(--color-border)] p-2";
const post = <T,>(body: object) =>
  fetchAdminJson<T>("/api/admin/internships", { method: "POST", body: JSON.stringify(body) });

/**
 * Why a screen shows an error. It is kept as a code (the key of the copy's `errors`), with the
 * caught error where the screen does not know how to write it in both languages, and written
 * when the screen renders.
 */
type ScreenError = { code: keyof typeof internshipCopy.zh.errors; cause?: unknown };

/** The error to keep for a failed action: a code the screens know, or the caught error. */
function failure(
  cause: unknown,
  fallback: "settings_failed" | "review_failed" | "attachment_failed",
): ScreenError {
  const code = internshipErrorCode(cause);
  return code ? { code } : { code: fallback, cause };
}

type IntakePreviewData = {
  preview_id: string;
  before: IntakeBody;
  after: IntakeBody;
  existing_applications_preserved: number;
};

function sameIntake(a: IntakeBody, b: IntakeBody) {
  const time = (value: string | null) => (value ? Date.parse(value) : null);
  return (
    a.name === b.name &&
    a.enabled === b.enabled &&
    a.instructions === b.instructions &&
    a.shelters.length === b.shelters.length &&
    a.shelters.every((s) => b.shelters.includes(s)) &&
    time(a.opens_at) === time(b.opens_at) &&
    time(a.closes_at) === time(b.closes_at)
  );
}

/** The before-and-after of an intake change, with the reason and the publish button. */
export function IntakePublishPreview({
  preview,
  reason,
  busy,
  onReasonChange,
  onPublish,
}: {
  preview: IntakePreviewData;
  reason: string;
  busy: boolean;
  onReasonChange: (reason: string) => void;
  onPublish: () => void;
}) {
  const copy = useAdminCopy(internshipCopy);
  const settings = copy.settings;
  const { language } = useAdminLanguage();
  const venues = (body: IntakeBody) =>
    settings.venuesLine(
      body.shelters.map((s) => (s === "cat" ? copy.shelters.cat : copy.shelters.dog)),
    );
  const time = (value: string | null) =>
    value ? formatAdminDateTime(value, language) : settings.unlimited;
  return (
    <div className="space-y-3 rounded border p-4">
      <h3>{settings.beforeAfter}</h3>
      <p>
        {preview.before.name} → {preview.after.name}
      </p>
      <p>
        {preview.before.enabled ? settings.open : settings.paused} →{" "}
        {preview.after.enabled ? settings.open : settings.paused}
      </p>
      <p>
        {venues(preview.before)} → {venues(preview.after)}
      </p>
      <dl className="space-y-2">
        {(
          [
            [settings.opensAt, time(preview.before.opens_at), time(preview.after.opens_at)],
            [settings.closesAt, time(preview.before.closes_at), time(preview.after.closes_at)],
            [
              settings.instructions,
              preview.before.instructions || settings.empty,
              preview.after.instructions || settings.empty,
            ],
          ] as const
        ).map(([label, before, after]) => (
          <div key={label}>
            <dt className="font-semibold">
              {label}
              {label !== settings.instructions && settings.hkTime}
            </dt>
            <dd className="whitespace-pre-wrap break-words">
              {before} → {after}
            </dd>
          </div>
        ))}
      </dl>
      <p>{settings.preserved(preview.existing_applications_preserved)}</p>
      <label>
        {settings.publishReason}
        <textarea
          className={field}
          value={reason}
          disabled={busy}
          maxLength={1000}
          onChange={(e) => onReasonChange(e.target.value)}
        />
      </label>
      <button
        disabled={busy || !reason.trim()}
        className="rounded border px-4 py-2"
        onClick={onPublish}
      >
        {settings.publish}
      </button>
    </div>
  );
}

export function IntakeSettings() {
  const copy = useAdminCopy(internshipCopy);
  const { language } = useAdminLanguage();
  const settings = copy.settings;
  const [body, setBody] = useState<IntakeBody>();
  const [preview, setPreview] = useState<{ data: IntakePreviewData; revision: number }>();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<ScreenError | null>(null);
  const [notice, setNotice] = useState<keyof typeof copy.notices | null>(null);
  const [pending, setPending] = useState<
    "save_intake" | "preview_intake" | "publish_intake" | "reload" | null
  >(null);
  const busy = pending !== null;
  const locked = busy && pending !== "preview_intake";
  const generation = useRef(0);
  const [replacement, setReplacement] = useState<{ body: IntakeBody; reason: string }>();
  const edit = (next: IntakeBody) => {
    generation.current++;
    setBody(next);
    setPreview(undefined);
    setNotice(null);
    setReason("");
  };
  const q = useQuery({
    queryKey: ["internship-settings"],
    queryFn: () =>
      post<{
        draft: { body: IntakeBody; revision: number };
        current: { body: IntakeBody };
        history: { id: string; body: IntakeBody; reason: string }[];
      }>({ action: "settings" }),
  });
  const value = body ?? q.data?.draft.body;
  const saved = q.data?.draft;
  const dirty = Boolean(body && saved && !sameIntake(body, saved.body));
  const currentPreview =
    preview &&
    saved &&
    preview.revision === saved.revision &&
    !dirty &&
    sameIntake(preview.data.after, saved.body)
      ? preview.data
      : undefined;
  const act = async (action: "save_intake" | "preview_intake" | "publish_intake") => {
    if (
      !saved ||
      busy ||
      (action === "preview_intake" && dirty) ||
      (action === "publish_intake" && !currentPreview)
    )
      return;
    const requestedGeneration = generation.current;
    setPending(action);
    setError(null);
    try {
      if (action === "save_intake") {
        await post({
          action,
          body: intakeSchema.parse(value),
          expected_revision: q.data?.draft.revision,
        });
        setBody(undefined);
        setPreview(undefined);
        await q.refetch();
        setNotice("draft_saved");
      } else if (action === "preview_intake") {
        const data = await post<IntakePreviewData>({ action, expected_revision: saved.revision });
        if (generation.current === requestedGeneration)
          setPreview({ data, revision: saved.revision });
      } else {
        await post({
          action,
          preview_id: currentPreview?.preview_id,
          idempotency_key: crypto.randomUUID(),
          reason,
        });
        setPreview(undefined);
        await q.refetch();
        setNotice("published");
      }
    } catch (e) {
      if (action === "preview_intake" && generation.current !== requestedGeneration) return;
      setError(failure(e, "settings_failed"));
      // A 409/404 means the draft revision or preview is stale: load the current one (BUG-61).
      if (shouldReloadAfterInternshipError(e)) {
        setPending("reload");
        setPreview(undefined);
        await q.refetch();
        // Only the refreshed draft may be submitted with its new revision.
        setBody(undefined);
      }
    } finally {
      setPending(null);
    }
  };
  if (!value) {
    return q.error ? (
      <LoadFailure error={q.error} onRetry={() => void q.refetch()} />
    ) : (
      <p>{settings.loading}</p>
    );
  }
  // A reason the caught error gave is shown as it came; otherwise the message for the code.
  const errorMessage = error
    ? (adminErrorMessage(error.cause, language) ?? copy.errors[error.code])
    : "";
  return (
    <details className="space-y-4 rounded border p-4">
      <summary className="cursor-pointer font-semibold">{settings.summary}</summary>
      <p>{settings.current(Boolean(q.data?.current.body.enabled))}</p>
      <fieldset disabled={locked} className="space-y-4">
        <label className="block">
          {settings.titleLabel}
          <input
            className={field}
            maxLength={150}
            value={value.name}
            onChange={(e) => {
              edit({ ...value, name: e.target.value });
            }}
          />
        </label>
        <label className="block">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => {
              edit({ ...value, enabled: e.target.checked });
            }}
          />
          {settings.enabled}
        </label>
        <fieldset>
          <legend>{settings.venuesLegend}</legend>
          {(["cat", "dog"] as const).map((key) => (
            <label key={key} className="mr-4">
              <input
                type="checkbox"
                checked={value.shelters.includes(key)}
                onChange={(e) => {
                  edit({
                    ...value,
                    shelters: e.target.checked
                      ? [...value.shelters, key]
                      : value.shelters.filter((s) => s !== key),
                  });
                }}
              />
              {copy.shelters[key]}
            </label>
          ))}
        </fieldset>
        {(["opens_at", "closes_at"] as const).map((key) => (
          <label className="block" key={key}>
            {key === "opens_at" ? settings.opensAt : settings.closesAt}
            {settings.timeHint}
            <input
              type="datetime-local"
              className={field}
              value={
                value[key]
                  ? new Date(Date.parse(value[key]!) + 8 * 3600000).toISOString().slice(0, 16)
                  : ""
              }
              onChange={(e) => {
                edit({ ...value, [key]: e.target.value ? e.target.value + ":00+08:00" : null });
              }}
            />
          </label>
        ))}
        <label className="block">
          {settings.instructions}
          <textarea
            className={field}
            maxLength={3000}
            value={value.instructions}
            onChange={(e) => {
              edit({ ...value, instructions: e.target.value });
            }}
          />
        </label>
      </fieldset>
      <div className="flex gap-3">
        <button
          disabled={busy || !dirty}
          className="rounded border px-4 py-2"
          onClick={() => act("save_intake")}
        >
          {settings.saveDraft}
        </button>
        <button
          disabled={busy || dirty}
          className="rounded border px-4 py-2"
          onClick={() => act("preview_intake")}
        >
          {settings.preview}
        </button>
      </div>
      {currentPreview && (
        <IntakePublishPreview
          preview={currentPreview}
          reason={reason}
          busy={busy}
          onReasonChange={setReason}
          onPublish={() => act("publish_intake")}
        />
      )}
      <h3>{settings.history}</h3>
      {q.data?.history.map((v) => (
        <p key={v.id}>
          {v.body.name} · {v.reason}{" "}
          <button
            className="underline"
            disabled={locked}
            onClick={() => (dirty ? setReplacement(v) : edit(v.body))}
          >
            {settings.duplicate}
          </button>
        </p>
      ))}
      <ConfirmActionDialog
        open={Boolean(replacement)}
        onOpenChange={(open) => {
          if (!open) setReplacement(undefined);
        }}
        title={settings.replaceTitle}
        consequence={settings.replacePrompt(
          value.name,
          replacement?.body.name ?? "",
          replacement?.reason ?? "",
        )}
        confirmLabel={settings.replace}
        destructive
        reason="none"
        onConfirm={async () => {
          if (replacement) edit(replacement.body);
        }}
      />
      {errorMessage && <p role="alert">{errorMessage}</p>}
      {notice && <p role="status">{copy.notices[notice]}</p>}
    </details>
  );
}
export function InternshipManagement() {
  const copy = useAdminCopy(internshipCopy);
  const { language } = useAdminLanguage();
  const identity = useQuery(adminIdentityQueryOptions());
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [draftQuery, setDraftQuery] = useState("");
  const [query, setQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  // The search is sent once typing pauses. Keyed on every keystroke, typing a name sent one
  // list request per character, and a slower early response could not be told from the last.
  useEffect(() => {
    const next = draftQuery.trim();
    if (next === query) return;
    const timer = window.setTimeout(() => {
      setQuery(next);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draftQuery, query]);
  const q = useQuery({
    queryKey: ["internships", "list", page, filterStatus, query],
    queryFn: () =>
      post<{
        applications: { id: string; name: string; institution: string; status: string }[];
        total: number;
      }>({
        action: "list",
        page,
        pageSize: 25,
        q: query,
        ...(filterStatus ? { status: filterStatus } : {}),
      }),
    // Paging keeps the current rows and pager on screen until the next page arrives.
    placeholderData: keepPreviousData,
  });
  const [selected, setSelected] = useState("");
  const [status, setStatus] = useState("needs_information");
  const [reason, setReason] = useState("");
  const [verified, setVerified] = useState(false);
  const [evidence, setEvidence] = useState("");
  const [error, setError] = useState<ScreenError | null>(null);
  const [busy, setBusy] = useState(false);
  const detail = useQuery({
    queryKey: ["internships", "detail", selected],
    queryFn: () =>
      post<{ application: InternshipApplication }>({ action: "detail", application_id: selected }),
    enabled: Boolean(selected),
  });
  const app = detail.data?.application;
  const statusNames: Record<string, string> = copy.statuses;
  const statusName = (code: string) => statusNames[code] ?? code;
  // A reason the caught error gave is shown as it came; otherwise the message for the code.
  const errorMessage = error
    ? (adminErrorMessage(error.cause, language) ?? copy.errors[error.code])
    : "";
  return (
    <section className="space-y-5">
      <h1 className="text-2xl font-bold">{copy.title}</h1>
      <p>{copy.intro}</p>
      {identity.data?.admin?.role === "admin" && <IntakeSettings />}
      <label className="block">
        {copy.searchLabel}
        <input
          className={field}
          value={draftQuery}
          onChange={(event) => setDraftQuery(event.target.value)}
        />
      </label>
      <label className="block">
        {copy.statusFilterLabel}
        <select
          className={field}
          value={filterStatus}
          onChange={(event) => {
            setFilterStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{copy.allStatuses}</option>
          {INTERNSHIP_STATUS_KEYS.map((key) => (
            <option key={key} value={key}>
              {copy.statuses[key]}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {copy.applicantLabel}
        <select
          className={field}
          aria-label={copy.applicantLabel}
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            setVerified(false);
            setReason("");
            setEvidence("");
          }}
        >
          <option value="">{copy.chooseApplication}</option>
          {q.data?.applications.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.institution} · {statusName(a.status)}
            </option>
          ))}
        </select>
      </label>
      {q.data && (
        <TablePager
          page={page}
          pageSize={25}
          total={q.data.total}
          onPageChange={setPage}
          busy={q.isPlaceholderData}
          label={copy.pagerLabel}
        />
      )}
      {detail.error && (
        <LoadFailure
          error={detail.error}
          onRetry={() => void detail.refetch()}
          title={copy.detailFailed}
          retryLabel={copy.retry}
        />
      )}
      {q.isLoading && <p>{copy.loading}</p>}
      {q.error && (
        <LoadFailure error={q.error} onRetry={() => void q.refetch()} title={copy.listFailed} />
      )}
      {app && (
        <article className="space-y-4 rounded border p-4">
          <h2 className="font-semibold">
            {app.contact_snapshot.name} · {statusName(app.status)}
          </h2>
          <p>
            {app.contact_snapshot.email} · {app.contact_snapshot.phone}
          </p>
          <p>
            {app.student_snapshot.institution} · {app.student_snapshot.course} ·{" "}
            {app.shelter === "cat" ? copy.shelters.cat : copy.shelters.dog}
          </p>
          <p className="whitespace-pre-wrap">{app.student_snapshot.statement}</p>
          <ul>
            {app.attachments.map((f) => (
              <li key={f.id}>
                <button
                  className="underline"
                  onClick={() => {
                    // The tab opens inside the click (before the await) so pop-up blockers
                    // allow it; it is pointed at the signed URL once that arrives.
                    void openResolvedUrlInPendingWindow(async () => {
                      const data = await fetchAdminJson<{ url: string }>(
                        `/api/internships/attachment?id=${encodeURIComponent(f.id)}`,
                      );
                      return data.url;
                    }).catch(() => setError({ code: "attachment_failed" }));
                  }}
                >
                  {f.label}
                </button>
              </li>
            ))}
          </ul>
          <h3>{copy.reviewHistory}</h3>
          {app.events.map((e) => (
            <p key={e.id}>
              {e.detail.reason ?? e.detail.statement ?? copy.recorded}
              {e.detail.evidence && ` · ${e.detail.evidence}`}
            </p>
          ))}
          {["submitted", "needs_information"].includes(app.status) && (
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError(null);
                try {
                  await post({
                    action: "review",
                    application_id: app.id,
                    expected_revision: app.revision,
                    idempotency_key: crypto.randomUUID(),
                    status,
                    reason,
                    student_verified: verified,
                    evidence,
                  });
                  await qc.invalidateQueries({ queryKey: ["internships"] });
                } catch (e) {
                  setError(failure(e, "review_failed"));
                  // Another reviewer moved the application on: load its current revision (BUG-61).
                  if (shouldReloadAfterInternshipError(e))
                    await qc.invalidateQueries({ queryKey: ["internships"] });
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                {copy.review.outcome}
                <select
                  className={field}
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="needs_information">{copy.review.needsInformation}</option>
                  <option value="approved">{copy.review.approve}</option>
                  <option value="rejected">{copy.review.reject}</option>
                </select>
              </label>
              <label className="block">
                {copy.review.reason}
                {/* required-reason: internship.reject */}
                <textarea
                  required
                  className={field}
                  maxLength={REQUIRED_REASON_MAX}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <label className="block">
                <input
                  type="checkbox"
                  checked={verified}
                  onChange={(e) => setVerified(e.target.checked)}
                />
                {copy.review.verified}
              </label>
              <label className="block">
                {copy.review.evidence}
                <textarea
                  className={field}
                  required={status === "approved"}
                  maxLength={2000}
                  value={evidence}
                  onChange={(e) => setEvidence(e.target.value)}
                />
              </label>
              <button
                className="rounded border px-4 py-2"
                disabled={busy || (status === "approved" && !verified)}
              >
                {copy.review.save}
              </button>
            </form>
          )}
        </article>
      )}
      {errorMessage && <p role="alert">{errorMessage}</p>}
    </section>
  );
}
