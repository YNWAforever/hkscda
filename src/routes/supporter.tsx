import { TaskPageHeader } from "../components/site/TaskPageHeader";
import { keepTail } from "../components/site/keepTail";
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { pageHead } from "@/lib/pageHead";

import {
  RecoverySessionUnavailableError,
  sameBrowserSession,
} from "../lib/supporters/recoverySession";
import { TurnstileWidget, turnstileEnabled } from "../components/site/TurnstileWidget";
import { recoveryCopy, type SupporterLanguage } from "../components/site/supporter/copy";
import { DonationLanguageSwitch } from "../components/site/DonationLanguageSwitch";
import { useDocumentLanguage } from "../components/site/useDocumentLanguage";

const SupporterPortal = lazy(() =>
  import("../components/site/supporter/SupporterPortal").then((module) => ({
    default: module.SupporterPortal,
  })),
);

type RecoveryError = keyof (typeof recoveryCopy)["en"]["errors"];

export const Route = createFileRoute("/supporter")({
  validateSearch: (search: Record<string, unknown>): { lang?: "en" } =>
    search.lang === "en" ? { lang: "en" } : {},
  head: ({ match }) => {
    const copy = recoveryCopy[match.search.lang ?? "zh-HK"];
    return pageHead({ title: copy.title, description: copy.description, path: "/supporter" });
  },
  component: SupporterRoute,
});

function SupporterRoute() {
  const language = Route.useSearch().lang ?? "zh-HK";
  const navigate = Route.useNavigate();
  return (
    <SupporterPage
      language={language}
      onLanguageChange={(next) =>
        void navigate({ search: next === "en" ? { lang: "en" } : {}, resetScroll: false })
      }
    />
  );
}

export function SupporterPage({
  language = "zh-HK",
  onLanguageChange,
}: {
  language?: SupporterLanguage;
  onLanguageChange?: (language: SupporterLanguage) => void;
} = {}) {
  const copy = recoveryCopy[language];
  useDocumentLanguage(language);
  const introduction = `${copy.description} ${copy.privacy}`;
  const [email, setEmail] = useState("");
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [code, setCode] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [challengeKey, setChallengeKey] = useState(0);
  const [stage, setStage] = useState<"request" | "code" | "verified">("request");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RecoveryError | "">("");
  const [accessToken, setAccessToken] = useState("");
  const currentAccessToken = useRef(accessToken);
  currentAccessToken.current = accessToken;
  const mounted = useRef(false);
  const authGeneration = useRef(0);

  useEffect(() => {
    mounted.current = true;
    const initialGeneration = ++authGeneration.current;
    let cancelled = false;
    let subscription: { unsubscribe: () => void } | undefined;
    void import("../lib/supabase")
      .then(({ getSupabaseClient }) => {
        if (cancelled) return;
        const client = getSupabaseClient();
        void client.auth.getSession().then(({ data }) => {
          if (!mounted.current || initialGeneration !== authGeneration.current) return;
          currentAccessToken.current = data.session?.access_token ?? "";
          setAccessToken(currentAccessToken.current);
          if (data.session) setStage("verified");
        });
        const { data } = client.auth.onAuthStateChange((_event, session) => {
          if (!mounted.current) return;
          authGeneration.current++;
          const token = session?.access_token ?? "";
          if (!sameBrowserSession(currentAccessToken.current, token)) setError("");
          currentAccessToken.current = token;
          setAccessToken(token);
          setStage(session ? "verified" : "request");
          if (!session) {
            setCode("");
            setVerifiedEmail("");
            setChallengeId("");
          }
        });
        subscription = data.subscription;
      })
      .catch(() => {
        if (mounted.current) setError("unavailable");
      });
    return () => {
      mounted.current = false;
      cancelled = true;
      subscription?.unsubscribe();
    };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const attemptGeneration = authGeneration.current;
    const currentAttempt = () => mounted.current && attemptGeneration === authGeneration.current;
    try {
      if (stage === "request") {
        const normalized = email.trim().toLowerCase();
        const response = await fetch("/api/supporter/recovery", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: normalized, challengeToken }),
          cache: "no-store",
        });
        if (!response.ok) throw new Error("request");
        const result: unknown = await response.json();
        if (!currentAttempt()) return;
        if (
          !result ||
          typeof result !== "object" ||
          !("challengeId" in result) ||
          typeof result.challengeId !== "string" ||
          !/^[0-9a-f-]{36}$/.test(result.challengeId)
        )
          throw new Error("request");
        setChallengeId(result.challengeId);
        setVerifiedEmail(normalized);
        setStage("code");
        setCode("");
      } else {
        const { captureRecoverySessionAttempt, installRecoverySession } =
          await import("../lib/supabase");
        const sessionSnapshot = await captureRecoverySessionAttempt(currentAttempt);
        const response = await fetch("/api/supporter/recovery/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            email: verifiedEmail,
            challengeId,
            code: code.trim(),
            challengeToken,
          }),
        });
        if (!response.ok) throw new Error("verify");
        const session: unknown = await response.json();
        if (!currentAttempt()) return;
        if (
          !session ||
          typeof session !== "object" ||
          !("access_token" in session) ||
          !("refresh_token" in session) ||
          typeof session.access_token !== "string" ||
          typeof session.refresh_token !== "string"
        )
          throw new Error("verify");
        const { data, error: verifyError } = await installRecoverySession(
          {
            access_token: session.access_token,
            refresh_token: session.refresh_token,
          },
          currentAttempt,
          sessionSnapshot,
        );
        if (verifyError || !data.session) throw new Error("verify");
        if (mounted.current) setCode("");
      }
    } catch (failure) {
      if (!currentAttempt()) return;
      setError(
        failure instanceof RecoverySessionUnavailableError
          ? "unavailable"
          : stage === "request"
            ? "request"
            : "verify",
      );
    } finally {
      if (mounted.current) {
        // Both forms require a fresh token after every attempt, including a downstream failure.
        setChallengeToken("");
        setChallengeKey((value) => value + 1);
        setBusy(false);
      }
    }
  }

  return (
    <main lang={language} className="mx-auto max-w-2xl px-5 py-12">
      <TaskPageHeader kicker={copy.kicker} title={copy.title}>
        <p>{language === "zh-HK" ? keepTail(introduction) : introduction}</p>
      </TaskPageHeader>
      {onLanguageChange && (
        <div className="mt-4">
          <DonationLanguageSwitch language={language} onChange={onLanguageChange} />
        </div>
      )}
      {stage === "verified" ? (
        accessToken ? (
          <Suspense
            fallback={
              <p role="status" className="mt-8">
                {copy.sessionChecking}
              </p>
            }
          >
            <SupporterPortal accessToken={accessToken} language={language} />
          </Suspense>
        ) : (
          <p role="status" className="mt-8">
            {copy.sessionChecking}
          </p>
        )
      ) : (
        <form className="mt-8 space-y-5" onSubmit={(event) => void submit(event)}>
          {stage === "request" ? (
            <label className="block">
              {copy.email}
              <input
                className="mt-2 block min-h-11 w-full rounded-lg border px-3"
                type="email"
                required
                autoComplete="email"
                value={email}
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
          ) : (
            <>
              <p role="status">{copy.codeSent(verifiedEmail)}</p>
              <label className="block">
                {copy.code}
                <input
                  className="mt-2 block min-h-11 w-full rounded-lg border px-3"
                  required
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  value={code}
                  disabled={busy}
                  onChange={(event) => setCode(event.target.value)}
                />
              </label>
            </>
          )}
          <div>
            <p className="mb-2 text-sm text-[var(--color-text-muted)]">{copy.captcha}</p>
            {turnstileEnabled && (
              <TurnstileWidget
                key={challengeKey}
                language={language}
                onVerify={setChallengeToken}
                onExpire={() => setChallengeToken("")}
              />
            )}
          </div>
          <button
            className="btn-primary min-h-11"
            type="submit"
            disabled={busy || (turnstileEnabled && !challengeToken)}
          >
            {busy ? copy.working : stage === "request" ? copy.request : copy.verify}
          </button>
          {stage === "code" && (
            <button
              className="btn-secondary ml-3 min-h-11"
              type="button"
              disabled={busy}
              onClick={() => {
                setStage("request");
                setVerifiedEmail("");
                setChallengeId("");
                setCode("");
                setError("");
              }}
            >
              {copy.startOver}
            </button>
          )}
          {error && (
            <p role="alert" className="text-[var(--color-error)]">
              {copy.errors[error]}
            </p>
          )}
        </form>
      )}
    </main>
  );
}
