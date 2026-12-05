import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminLanguageProvider, adminCopy } from "../../components/admin/adminI18n";
import { renderAdminInEnglish } from "../../components/admin/i18n/testing";
import { AdminSessionRequestError } from "../../lib/admin/sessionMemory";
import { AdminLoginContent } from "./-loginContent";
import { signInErrorText } from "./-signInErrorText";

describe("AdminLoginContent", () => {
  test("offers password recovery from the sign-in form", () => {
    const markup = renderToStaticMarkup(
      <AdminLanguageProvider>
        <AdminLoginContent passwordResetSuccess={false} onSignedIn={() => {}} />
      </AdminLanguageProvider>,
    );
    expect(markup).toContain("忘記密碼？");
    expect(markup).toContain('type="password"');
    expect(markup).toMatch(/<input[^>]*id="admin-login-email"[^>]*disabled=""/);
    expect(markup).toMatch(/<input[^>]*id="admin-login-password"[^>]*disabled=""/);
    expect(markup).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });

  test("contains complete English recovery copy", () => {
    expect(adminCopy.en.login.forgotPassword).toBe("Forgot password?");
    expect(adminCopy.en.login.resetSent).toContain("If an account exists");
    expect(adminCopy.zh.login.forgotPassword).toBe("忘記密碼？");
  });

  test("renders exactly one h1 naming the sign-in page", () => {
    const markup = renderToStaticMarkup(
      <AdminLanguageProvider>
        <AdminLoginContent passwordResetSuccess={false} onSignedIn={() => {}} />
      </AdminLanguageProvider>,
    );
    expect((markup.match(/<h1[\s>]/g) ?? []).length).toBe(1);
    expect(markup).toMatch(/<h1[^>]*>[^<]*管理後台登入[^<]*<\/h1>/);
    // styles.css gives every heading bold weight and tight tracking; the subtitle
    // was a normal-weight line, so the h1 must opt back out.
    expect(markup).toMatch(/<h1[^>]*class="[^"]*\bfont-normal\b/);
    expect(markup).toMatch(/<h1[^>]*class="[^"]*\btracking-normal\b/);
    // AdminLanguageProvider always starts in zh, so the English heading is
    // checked through the copy table that the h1 renders from.
    expect(adminCopy.en.login.subtitle).toBe("Admin sign in");
    expect(adminCopy.en.login.resetTitle).toBe("Reset password");
  });

  test("shows the completed-reset message when redirected from recovery", () => {
    const markup = renderToStaticMarkup(
      <AdminLanguageProvider>
        <AdminLoginContent passwordResetSuccess onSignedIn={() => {}} />
      </AdminLanguageProvider>,
    );
    expect(markup).toContain("密碼已更新");
  });

  test("AUTH-02: explains a refused mid-session account on the sign-in form", () => {
    const markup = renderToStaticMarkup(
      <AdminLanguageProvider>
        <AdminLoginContent passwordResetSuccess={false} noAdminAccess onSignedIn={() => {}} />
      </AdminLanguageProvider>,
    );
    expect(markup).toContain("此帳戶沒有管理後台權限，或已被停用");
    expect(markup).toContain('role="alert"');
  });

  test("declares the language of the page it shows", () => {
    const chinese = renderToStaticMarkup(
      <AdminLanguageProvider>
        <AdminLoginContent passwordResetSuccess={false} onSignedIn={() => {}} />
      </AdminLanguageProvider>,
    );
    expect(chinese).toMatch(/<main[^>]*lang="zh-HK"/);

    const english = renderAdminInEnglish(
      <AdminLoginContent passwordResetSuccess={false} onSignedIn={() => {}} />,
    );
    expect(english).toMatch(/<main[^>]*lang="en"/);
    expect(english).not.toContain('lang="zh-HK"');
    expect(english).toMatch(/<h1[^>]*>[^<]*Admin sign in[^<]*<\/h1>/);
  });

  test("a rate limit or an outage is not reported as a wrong password", () => {
    // Every failure used to read "Email or password is incorrect".
    for (const language of ["zh", "en"] as const) {
      const text = adminCopy[language].login;
      expect(signInErrorText(new AdminSessionRequestError("invalid_credentials"), text)).toBe(
        text.error,
      );
      expect(signInErrorText(new AdminSessionRequestError("rate_limited"), text)).toBe(
        text.rateLimited,
      );
      expect(signInErrorText(new AdminSessionRequestError("unavailable"), text)).toBe(
        text.unavailable,
      );
      expect(signInErrorText(new TypeError("Failed to fetch"), text)).toBe(text.unavailable);
    }
  });
});
