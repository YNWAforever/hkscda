export function DonationLanguageSwitch({
  language,
  onChange,
}: {
  language: "zh-HK" | "en";
  onChange: (language: "zh-HK" | "en") => void;
}) {
  return (
    <div className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-1 text-xs font-bold">
      {(["zh-HK", "en"] as const).map((lang) => (
        <button
          key={lang}
          type="button"
          aria-pressed={language === lang}
          onClick={() => onChange(lang)}
          className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 transition-colors ${
            language === lang
              ? "bg-[var(--color-primary)] text-white"
              : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
          }`}
        >
          {lang === "zh-HK" ? "繁" : "EN"}
        </button>
      ))}
    </div>
  );
}
