import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { AdminLanguageToggle, useAdminLanguage } from "../../components/admin/adminI18n";
import { adminLanguageTag } from "../../components/admin/i18n/pageLanguage";
import { getAdminAuthClient } from "../../lib/admin/adminAuthClient";
import { clearLegacyAdminTokenStorage, loginAdminSession } from "../../lib/admin/sessionMemory";
import type { SignInRefusal } from "../../lib/admin/signInFlow";
import { requestAdminPasswordReset } from "../../lib/admin/passwordRecovery";
import { signInErrorText } from "./-signInErrorText";

/**
 * The sign-in form, kept out of the route file so the route's code-split component chunk
 * carries it: an extra export from a route file stays in the entry bundle every public visitor
 * downloads.
 */

const subscribeToHydration = () => () => {};
const clientReady = () => true;
const serverNotReady = () => false;

export function AdminLoginContent({
  passwordResetSuccess,
  noAdminAccess = false,
  onSignedIn,
}: {
  passwordResetSuccess: boolean;
  /** The admin's access was refused mid-session, so the page says why (AUTH-02). */
  noAdminAccess?: boolean;
  onSignedIn: () => void | Promise<SignInRefusal | undefined | void>;
}) {
  const { copy, language } = useAdminLanguage();
  const ready = useSyncExternalStore(subscribeToHydration, clientReady, serverNotReady);
  const [mode, setMode] = useState<"sign-in" | "request-reset">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const [invalid, setInvalid] = useState<
    "emailRequired" | "emailFormat" | "passwordRequired" | null
  >(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const forgot = useRef<HTMLButtonElement>(null);
  const modeChanged = useRef(false);
  useEffect(() => {
    const previous = document.title;
    document.title = `${mode === "sign-in" ? copy.login.subtitle : copy.login.resetTitle} · HKSCDA`;
    return () => {
      document.title = previous;
    };
  }, [mode, copy.login]);
  useEffect(() => {
    if (modeChanged.current) (mode === "sign-in" ? forgot.current : heading.current)?.focus();
  }, [mode]);
  function validate(event: FormEvent<HTMLFormElement>) {
    const field = event.currentTarget.querySelector<HTMLInputElement>("input:invalid");
    if (!field) return true;
    setInvalid(
      field.type === "password"
        ? "passwordRequired"
        : field.validity.valueMissing
          ? "emailRequired"
          : "emailFormat",
    );
    field.focus();
    return false;
  }
  const emailInvalid = invalid === "emailRequired" || invalid === "emailFormat";
  function showSignIn() {
    modeChanged.current = true;
    setInvalid(null);
    setMode("sign-in");
    setError(null);
    setResetSent(false);
  }

  function showPasswordReset() {
    modeChanged.current = true;
    setInvalid(null);
    setMode("request-reset");
    setError(null);
    setResetSent(false);
  }

  async function handleSignIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!validate(e)) return;
    setError(null);
    setLoading(true);
    // The session BFF sets the HttpOnly cookies and returns the short-lived access token,
    // which stays in this tab's memory only (no web-storage write anywhere).
    try {
      await loginAdminSession(email, password);
    } catch (caught) {
      setLoading(false);
      // Only a refused password is "incorrect": a rate limit or an outage told staff their
      // password was wrong, sending them to reset a password that was fine.
      setError(signInErrorText(caught, copy.login));
      return;
    }
    setLoading(false);
    clearLegacyAdminTokenStorage();
    // A refused account (no admin row, or disabled) is signed out and told why here,
    // instead of landing on an admin page that can never load (BUG-57).
    if ((await onSignedIn()) === "no_admin_access") setError(copy.login.noAdminAccess);
  }

  async function handleResetRequest(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!validate(e)) return;
    setError(null);
    setLoading(true);
    const result = await requestAdminPasswordReset({
      auth: getAdminAuthClient().auth,
      email,
      origin: window.location.origin,
    });
    setLoading(false);

    if (!result.ok) {
      setError(copy.login.resetError);
      return;
    }

    setResetSent(true);
  }

  return (
    <main
      className="min-h-screen bg-[var(--color-panel)] flex items-center justify-center px-4"
      lang={adminLanguageTag(language)}
    >
      <div className="w-full max-w-sm bg-white rounded-2xl p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-2xl font-bold">HKSCDA</p>
            <h1
              tabIndex={-1}
              ref={heading}
              className="text-sm font-normal tracking-normal text-[var(--color-text-muted)] mt-1"
            >
              {mode === "request-reset" ? copy.login.resetTitle : copy.login.subtitle}
            </h1>
          </div>
          <AdminLanguageToggle />
        </div>

        {passwordResetSuccess && mode === "sign-in" && (
          <p
            role="status"
            className="rounded-lg bg-[var(--color-success-highlight)] px-3 py-2 text-sm text-[var(--color-success)]"
          >
            {copy.login.passwordUpdated}
          </p>
        )}

        {noAdminAccess && mode === "sign-in" && (
          <p
            role="alert"
            className="rounded-lg bg-[var(--color-warning-highlight)] px-3 py-2 text-sm text-[var(--color-warning)]"
          >
            {copy.login.noAdminAccess}
          </p>
        )}

        {mode === "request-reset" ? (
          resetSent ? (
            <div className="space-y-4">
              <p
                role="status"
                className="rounded-lg bg-[var(--color-success-highlight)] px-3 py-2 text-sm text-[var(--color-success)]"
              >
                {copy.login.resetSent}
              </p>
              <button
                type="button"
                onClick={showSignIn}
                className="w-full py-2.5 border border-[var(--color-border)] rounded-lg font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] transition-colors"
              >
                {copy.login.backToLogin}
              </button>
            </div>
          ) : (
            <form noValidate onSubmit={handleResetRequest} className="space-y-4">
              <p className="text-sm text-[var(--color-text-muted)]">
                {copy.login.resetInstructions}
              </p>
              <div>
                <label className="block text-sm font-medium mb-1" htmlFor="admin-reset-email">
                  {copy.login.email}
                </label>
                <input
                  id="admin-reset-email"
                  disabled={!ready}
                  type="email"
                  value={email}
                  aria-invalid={emailInvalid || undefined}
                  aria-describedby={emailInvalid ? "admin-email-error" : undefined}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailInvalid) setInvalid(null);
                  }}
                  autoComplete="email"
                  required
                  className="w-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-highlight)]"
                />
                {emailInvalid && (
                  <p
                    id="admin-email-error"
                    role="alert"
                    className="text-sm text-[var(--color-error)]"
                  >
                    {copy.login[invalid]}
                  </p>
                )}
              </div>
              {error && (
                <p role="alert" className="text-[var(--color-error)] text-sm">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={!ready || loading}
                className="w-full py-2.5 bg-[var(--color-primary)] text-[var(--color-primary-foreground)] rounded-lg font-medium hover:bg-[var(--color-primary-hover)] transition-colors disabled:opacity-60"
              >
                {loading ? copy.login.sendingResetLink : copy.login.sendResetLink}
              </button>
              <button
                type="button"
                onClick={showSignIn}
                disabled={!ready || loading}
                className="w-full py-2 text-sm font-medium text-[var(--color-primary)] hover:underline disabled:opacity-60"
              >
                {copy.login.backToLogin}
              </button>
            </form>
          )
        ) : (
          <form noValidate onSubmit={handleSignIn} className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1" htmlFor="admin-login-email">
                {copy.login.email}
              </label>
              <input
                id="admin-login-email"
                disabled={!ready}
                type="email"
                value={email}
                aria-invalid={emailInvalid || undefined}
                aria-describedby={emailInvalid ? "admin-email-error" : undefined}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailInvalid) setInvalid(null);
                }}
                autoComplete="email"
                required
                className="w-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-highlight)]"
              />
              {emailInvalid && (
                <p
                  id="admin-email-error"
                  role="alert"
                  className="text-sm text-[var(--color-error)]"
                >
                  {copy.login[invalid]}
                </p>
              )}
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-3">
                <label className="block text-sm font-medium" htmlFor="admin-login-password">
                  {copy.login.password}
                </label>
                <button
                  type="button"
                  ref={forgot}
                  onClick={showPasswordReset}
                  className="text-sm font-medium text-[var(--color-primary)] hover:underline"
                >
                  {copy.login.forgotPassword}
                </button>
              </div>
              <input
                id="admin-login-password"
                disabled={!ready}
                type="password"
                value={password}
                aria-invalid={invalid === "passwordRequired" || undefined}
                aria-describedby={
                  invalid === "passwordRequired" ? "admin-password-error" : undefined
                }
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (invalid === "passwordRequired") setInvalid(null);
                }}
                autoComplete="current-password"
                required
                className="w-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-highlight)]"
              />
              {invalid === "passwordRequired" && (
                <p
                  id="admin-password-error"
                  role="alert"
                  className="text-sm text-[var(--color-error)]"
                >
                  {copy.login[invalid]}
                </p>
              )}
            </div>
            {error && (
              <p role="alert" className="text-[var(--color-error)] text-sm">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={!ready || loading}
              className="w-full py-2.5 bg-[var(--color-primary)] text-[var(--color-primary-foreground)] rounded-lg font-medium hover:bg-[var(--color-primary-hover)] transition-colors disabled:opacity-60"
            >
              {loading ? copy.login.loading : copy.login.submit}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
