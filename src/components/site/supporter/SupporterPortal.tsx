import { useQueryClient } from "@tanstack/react-query";
import { Download, LoaderCircle, LogOut, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { signOutCurrentSession } from "../../../lib/supabase";
import { sameBrowserSession } from "../../../lib/supporters/recoverySession";
import type { PortalRecords } from "../../../lib/supporters/portal.server";
import { portalCopy, type SupporterLanguage } from "./copy";

type PortalError = keyof (typeof portalCopy)["en"]["errors"];

export function SupporterRecordSummary({
  records,
  onReceipt,
  onPreference,
  preferenceSaving,
  preferenceSaved = false,
  downloading = null,
  preferenceError,
  failedReceipt,
  language = "zh-HK",
}: {
  records: PortalRecords;
  onReceipt: (receiptId: string) => void;
  onPreference: (status: "opt_in" | "opt_out") => void;
  preferenceSaving: boolean;
  preferenceSaved?: boolean;
  downloading?: string | null;
  preferenceError?: "preference" | "unlinked" | "";
  failedReceipt?: string | null;
  language?: SupporterLanguage;
}) {
  const copy = portalCopy[language];
  const locale = language === "en" ? "en-HK" : language;
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: "HKD" });
  const money = (cents: number) => currency.format(cents / 100);
  const calendar = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "Asia/Hong_Kong",
  });
  const date = (value: string) =>
    Number.isFinite(Date.parse(value)) ? calendar.format(new Date(value)) : copy.dateUnknown;
  const statusLabel = (labels: Record<string, string>, status: string) =>
    Object.hasOwn(labels, status) ? labels[status] : copy.statusUnknown;
  const payments = (rows: PortalRecords["donations"], labels: Record<string, string>) => (
    <ul className="mt-3 divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
          <div>
            <p className="font-semibold tabular-nums">{money(row.amountCents)}</p>
            <p className="text-sm text-[var(--color-text-muted)]">{date(row.createdAt)}</p>
          </div>
          <span className="rounded-full bg-[var(--color-primary-highlight)] px-3 py-1 text-sm font-medium text-[var(--color-text)]">
            {statusLabel(labels, row.status)}
          </span>
        </li>
      ))}
    </ul>
  );
  const empty =
    !records.adoption.length &&
    !records.sponsorship.length &&
    !records.donations.length &&
    !records.receipts.length;
  return (
    <div className="mt-6 min-w-0 space-y-7 [overflow-wrap:anywhere]">
      {empty && (
        <p role="status" className="rounded-lg bg-[var(--color-surface-offset)] p-4">
          {copy.empty}
        </p>
      )}
      {!empty && (
        <section aria-labelledby="supporter-adoption">
          <h3 id="supporter-adoption" className="text-xl font-semibold">
            {copy.adoption}
          </h3>
          {records.adoption.length ? (
            <ul className="mt-3 space-y-2">
              {records.adoption.map((row) => (
                <li key={row.id} className="rounded-lg border border-[var(--color-border)] p-4">
                  {copy.adoptionEntry(date(row.createdAt))}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2">{copy.adoptionEmpty}</p>
          )}
        </section>
      )}
      {!empty && (
        <section aria-labelledby="supporter-sponsor">
          <h3 id="supporter-sponsor" className="text-xl font-semibold">
            {copy.sponsorship}
          </h3>
          {records.sponsorship.length ? (
            payments(records.sponsorship, copy.sponsorshipStatus)
          ) : (
            <p className="mt-2">{copy.sponsorshipEmpty}</p>
          )}
        </section>
      )}
      {!empty && (
        <section aria-labelledby="supporter-donations">
          <h3 id="supporter-donations" className="text-xl font-semibold">
            {copy.donations}
          </h3>
          {records.donations.length ? (
            payments(records.donations, copy.donationStatus)
          ) : records.receipts.length === 0 ? (
            <p className="mt-2">{copy.donationsEmpty}</p>
          ) : null}
          {records.receipts.length > 0 && (
            <ul className="mt-3 space-y-2">
              {records.receipts.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--color-surface-offset)] p-4"
                >
                  <div className="min-w-0">
                    <p className="font-semibold" id={`receipt-${row.id}`}>
                      {copy.receipt(row.receiptNo)}
                    </p>
                    <p className="text-sm tabular-nums">
                      {date(row.issuedAt)} · {money(row.totalAmountCents)}
                    </p>
                  </div>
                  {row.downloadable ? (
                    <button
                      type="button"
                      className="btn-secondary min-h-11 gap-2 disabled:cursor-wait"
                      aria-describedby={`receipt-${row.id}`}
                      disabled={downloading !== null}
                      onClick={() => onReceipt(row.id)}
                    >
                      {downloading === row.id ? (
                        <>
                          <LoaderCircle
                            size={18}
                            aria-hidden="true"
                            className="motion-safe:animate-spin"
                          />
                          {copy.downloading}
                        </>
                      ) : (
                        <>
                          <Download size={18} aria-hidden="true" />
                          {copy.download}
                        </>
                      )}
                    </button>
                  ) : (
                    <span>{copy.preparing}</span>
                  )}
                  {failedReceipt === row.id && (
                    <p role="alert" className="w-full text-[var(--color-error)]">
                      {copy.errors.receipt}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <section
        aria-labelledby="supporter-preferences"
        className="border-t border-[var(--color-border)] pt-5"
      >
        <h3 id="supporter-preferences" className="text-xl font-semibold">
          {copy.preferences}
        </h3>
        <p className="mt-2">
          {copy.marketing}
          <strong>{copy.marketingStatus[records.marketingEmail ?? "unknown"]}</strong>
          {copy.transactionMessages}
        </p>
        <p className="mt-2">{copy.preferenceConsent}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          {records.marketingEmail !== "opt_in" && (
            <button
              type="button"
              className="btn-secondary min-h-11"
              disabled={preferenceSaving}
              onClick={() => onPreference("opt_in")}
            >
              {copy.optIn}
            </button>
          )}
          {records.marketingEmail !== "opt_out" && (
            <button
              type="button"
              className="btn-secondary min-h-11"
              disabled={preferenceSaving}
              onClick={() => onPreference("opt_out")}
            >
              {copy.optOut}
            </button>
          )}
        </div>
        <p role="status" className="mt-2 text-[var(--color-success)]">
          {preferenceSaving ? copy.saving : preferenceSaved ? copy.saved : null}
        </p>
        {preferenceError && (
          <p role="alert" className="mt-2 text-[var(--color-error)]">
            {copy.errors[preferenceError]}
          </p>
        )}
      </section>
    </div>
  );
}

export function SupporterPortal({
  accessToken,
  language = "zh-HK",
}: {
  accessToken: string;
  language?: SupporterLanguage;
}) {
  const copy = portalCopy[language];
  const queryClient = useQueryClient();
  const currentToken = useRef(accessToken);
  const observedToken = useRef(accessToken);
  if (observedToken.current !== accessToken) {
    observedToken.current = accessToken;
    currentToken.current = accessToken;
  }
  const [loaded, setLoaded] = useState<{ token: string; records: PortalRecords } | null>(null);
  const [reload, setReload] = useState(0);
  const [recordsFailed, setRecordsFailed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutFailureToken, setLogoutFailureToken] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const visibleError: PortalError | "" =
    logoutFailureToken && sameBrowserSession(logoutFailureToken, accessToken)
      ? "signOut"
      : recordsFailed
        ? "records"
        : "";
  const [preferenceSaving, setPreferenceSaving] = useState(false);
  const [preferenceSaved, setPreferenceSaved] = useState(false);
  const [preferenceError, setPreferenceError] = useState<"preference" | "unlinked" | "">("");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [failedReceipt, setFailedReceipt] = useState<string | null>(null);
  const records = loaded?.token === accessToken ? loaded.records : null;

  useEffect(() => {
    currentToken.current = accessToken;
    setSigningOut(false);
    setPreferenceSaving(false);
    setPreferenceSaved(false);
    setPreferenceError("");
    setDownloading(null);
    setFailedReceipt(null);
    const controller = new AbortController();
    setLoaded(null);
    setRecordsFailed(false);
    void fetch("/api/supporter/records", {
      headers: { authorization: "Bearer " + accessToken },
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("records");
        const data = (await response.json()) as PortalRecords;
        if (
          !Array.isArray(data.adoption) ||
          !Array.isArray(data.sponsorship) ||
          !Array.isArray(data.donations) ||
          !Array.isArray(data.receipts)
        ) {
          throw new Error("records");
        }
        if (!controller.signal.aborted && currentToken.current === accessToken)
          setLoaded({ token: accessToken, records: data });
      })
      .catch(() => {
        if (!controller.signal.aborted && currentToken.current === accessToken)
          setRecordsFailed(true);
      });
    return () => {
      if (currentToken.current === accessToken) currentToken.current = "";
      controller.abort();
    };
  }, [accessToken, reload]);

  useEffect(() => () => queryClient.clear(), [accessToken, queryClient]);

  async function downloadReceipt(receiptId: string) {
    if (downloading !== null || !records) return;
    setDownloading(receiptId);
    setFailedReceipt(null);
    try {
      const response = await fetch("/api/supporter/receipts/" + encodeURIComponent(receiptId), {
        headers: { authorization: "Bearer " + accessToken },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("receipt");
      const { url } = (await response.json()) as { url?: string };
      if (currentToken.current !== accessToken) return;
      if (!url) throw new Error("receipt");
      const target = new URL(url);
      if (target.protocol !== "https:" && target.hostname !== "127.0.0.1") throw new Error("url");
      window.location.assign(target.toString());
    } catch {
      if (currentToken.current === accessToken) setFailedReceipt(receiptId);
    } finally {
      if (currentToken.current === accessToken) setDownloading(null);
    }
  }

  async function updatePreference(status: "opt_in" | "opt_out") {
    if (preferenceSaving || !records) return;
    setPreferenceSaving(true);
    setPreferenceSaved(false);
    setPreferenceError("");
    try {
      const response = await fetch("/api/supporter/preferences", {
        method: "POST",
        headers: {
          authorization: "Bearer " + accessToken,
          "content-type": "application/json",
        },
        body: JSON.stringify({ marketingEmail: status }),
        cache: "no-store",
      });
      if (!response.ok) throw new Error("preference");
      const result = (await response.json()) as { status?: string };
      if (currentToken.current !== accessToken) return;
      if (result.status === "unlinked") {
        setPreferenceError("unlinked");
        return;
      }
      if (result.status !== status) throw new Error("preference");
      setLoaded((previous) =>
        previous?.token === accessToken
          ? { token: accessToken, records: { ...previous.records, marketingEmail: status } }
          : previous,
      );
      setPreferenceSaved(true);
    } catch {
      if (currentToken.current === accessToken) {
        setPreferenceError("preference");
      }
    } finally {
      if (currentToken.current === accessToken) setPreferenceSaving(false);
    }
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setRecordsFailed(false);
    setLogoutFailureToken(null);
    currentToken.current = "";
    setLoaded(null);
    queryClient.clear();
    try {
      const { error: signOutError } = await signOutCurrentSession(accessToken);
      if (signOutError) throw signOutError;
      if (mounted.current) setLogoutFailureToken(null);
    } catch {
      if (mounted.current && observedToken.current === accessToken) {
        setSigningOut(false);
        setLogoutFailureToken(accessToken);
      }
    }
  }

  return (
    <section className="mt-8 min-w-0" aria-labelledby="supporter-records-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="supporter-records-title" className="text-2xl font-semibold">
          {copy.title}
        </h2>
        <button
          type="button"
          className="btn-secondary min-h-11 gap-2"
          disabled={signingOut}
          onClick={() => void signOut()}
        >
          <LogOut size={18} aria-hidden="true" />
          {signingOut ? copy.signingOut : copy.signOut}
        </button>
      </div>
      {!records && !visibleError && !signingOut && (
        <p role="status" className="mt-4">
          {copy.loading}
        </p>
      )}
      {visibleError && (
        <div className="mt-4 rounded-lg border border-[var(--color-border)] p-4">
          <p role="alert" className="text-[var(--color-error)]">
            {copy.errors[visibleError]}
          </p>
          {visibleError === "records" && (
            <button
              type="button"
              className="btn-secondary mt-3 min-h-11 gap-2"
              onClick={() => setReload((attempt) => attempt + 1)}
            >
              <RotateCw size={18} aria-hidden="true" />
              {copy.retry}
            </button>
          )}
        </div>
      )}
      {records && (
        <SupporterRecordSummary
          records={records}
          onReceipt={(id) => void downloadReceipt(id)}
          onPreference={(status) => void updatePreference(status)}
          preferenceSaving={preferenceSaving}
          preferenceSaved={preferenceSaved}
          preferenceError={preferenceError}
          downloading={downloading}
          failedReceipt={failedReceipt}
          language={language}
        />
      )}
    </section>
  );
}
