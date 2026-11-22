import { useQueryClient } from "@tanstack/react-query";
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
  language = "zh-HK",
}: {
  records: PortalRecords;
  onReceipt: (receiptId: string) => void;
  onPreference: (status: "opt_in" | "opt_out") => void;
  preferenceSaving: boolean;
  language?: SupporterLanguage;
}) {
  const copy = portalCopy[language];
  const locale = language === "en" ? "en-HK" : language;
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: "HKD" });
  const money = (cents: number) => currency.format(cents / 100);
  const date = (value: string) => new Date(value).toLocaleDateString(locale);
  const empty =
    !records.adoption.length &&
    !records.sponsorship.length &&
    !records.donations.length &&
    !records.receipts.length;
  return (
    <div className="mt-6 space-y-7">
      {empty && <p role="status">{copy.empty}</p>}
      <section aria-labelledby="supporter-adoption">
        <h2 id="supporter-adoption" className="text-xl font-semibold">
          {copy.adoption}
        </h2>
        {records.adoption.length ? (
          <ul className="mt-3 space-y-2">
            {records.adoption.map((row) => (
              <li key={row.id} className="rounded-lg border p-3">
                {copy.adoptionEntry(date(row.createdAt))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2">{copy.adoptionEmpty}</p>
        )}
      </section>
      <section aria-labelledby="supporter-sponsor">
        <h2 id="supporter-sponsor" className="text-xl font-semibold">
          {copy.sponsorship}
        </h2>
        {records.sponsorship.length ? (
          <ul className="mt-3 space-y-2">
            {records.sponsorship.map((row) => (
              <li key={row.id} className="rounded-lg border p-3">
                {date(row.createdAt)} · {money(row.amountCents)} · {row.status}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2">{copy.sponsorshipEmpty}</p>
        )}
      </section>
      <section aria-labelledby="supporter-donations">
        <h2 id="supporter-donations" className="text-xl font-semibold">
          {copy.donations}
        </h2>
        {records.donations.length ? (
          <ul className="mt-3 space-y-2">
            {records.donations.map((row) => (
              <li key={row.id} className="rounded-lg border p-3">
                {date(row.createdAt)} · {money(row.amountCents)} · {row.status}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2">{copy.donationsEmpty}</p>
        )}
        {records.receipts.length > 0 && (
          <ul className="mt-3 space-y-2">
            {records.receipts.map((row) => (
              <li key={row.id} className="rounded-lg border p-3">
                {copy.receipt(row.receiptNo)} · {money(row.totalAmountCents)}
                {row.downloadable ? (
                  <button
                    type="button"
                    className="btn-secondary ml-3 min-h-11"
                    onClick={() => onReceipt(row.id)}
                  >
                    {copy.download}
                  </button>
                ) : (
                  <span className="ml-3">{copy.preparing}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="supporter-preferences">
        <h2 id="supporter-preferences" className="text-xl font-semibold">
          {copy.preferences}
        </h2>
        <p className="mt-2">
          {copy.marketing}
          {copy.marketingStatus[records.marketingEmail ?? "unknown"]}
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
  const [error, setError] = useState<PortalError | "">("");
  const [logoutFailureToken, setLogoutFailureToken] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const visibleError =
    logoutFailureToken && sameBrowserSession(logoutFailureToken, accessToken) ? "signOut" : error;
  const [preferenceSaving, setPreferenceSaving] = useState(false);
  const records = loaded?.token === accessToken ? loaded.records : null;

  useEffect(() => {
    currentToken.current = accessToken;
    setPreferenceSaving(false);
    const controller = new AbortController();
    setLoaded(null);
    setError("");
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
        if (!controller.signal.aborted && currentToken.current === accessToken) setError("records");
      });
    return () => {
      if (currentToken.current === accessToken) currentToken.current = "";
      controller.abort();
      queryClient.clear();
    };
  }, [accessToken, queryClient]);

  async function downloadReceipt(receiptId: string) {
    setError("");
    try {
      const response = await fetch("/api/supporter/receipts/" + encodeURIComponent(receiptId), {
        headers: { authorization: "Bearer " + accessToken },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("receipt");
      const { url } = (await response.json()) as { url?: string };
      if (!url || currentToken.current !== accessToken) return;
      const target = new URL(url);
      if (target.protocol !== "https:" && target.hostname !== "127.0.0.1") throw new Error("url");
      window.location.assign(target.toString());
    } catch {
      if (currentToken.current === accessToken) {
        setError("receipt");
      }
    }
  }

  async function updatePreference(status: "opt_in" | "opt_out") {
    if (preferenceSaving || !records) return;
    setPreferenceSaving(true);
    setError("");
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
        setError("unlinked");
        return;
      }
      if (result.status !== status) throw new Error("preference");
      setLoaded((previous) =>
        previous?.token === accessToken
          ? { token: accessToken, records: { ...previous.records, marketingEmail: status } }
          : previous,
      );
    } catch {
      if (currentToken.current === accessToken) {
        setError("preference");
      }
    } finally {
      if (currentToken.current === accessToken) setPreferenceSaving(false);
    }
  }

  async function signOut() {
    setLogoutFailureToken(null);
    currentToken.current = "";
    setLoaded(null);
    queryClient.clear();
    try {
      const { error: signOutError } = await signOutCurrentSession(accessToken);
      if (signOutError) throw signOutError;
      if (mounted.current) setLogoutFailureToken(null);
    } catch {
      if (mounted.current) setLogoutFailureToken(accessToken);
    }
  }

  return (
    <section className="mt-8" aria-busy={!records && !visibleError}>
      <h2 className="text-2xl font-semibold">{copy.title}</h2>
      <button type="button" className="btn-secondary mt-4 min-h-11" onClick={() => void signOut()}>
        {copy.signOut}
      </button>
      {!records && !visibleError && (
        <p role="status" className="mt-4">
          {copy.loading}
        </p>
      )}
      {visibleError && (
        <p role="alert" className="mt-4 text-[var(--color-error)]">
          {copy.errors[visibleError]}
        </p>
      )}
      {records && (
        <SupporterRecordSummary
          records={records}
          onReceipt={(id) => void downloadReceipt(id)}
          onPreference={(status) => void updatePreference(status)}
          preferenceSaving={preferenceSaving}
          language={language}
        />
      )}
    </section>
  );
}
