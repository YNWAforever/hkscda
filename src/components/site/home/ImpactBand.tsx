import type { PublicImpactItem } from "../../../lib/animals/publicImpact";
import { revealOrder } from "../revealOnScroll";

const numberFormat = new Intl.NumberFormat("zh-HK");

const publishedAdoptions = [
  { label: "已領養貓貓", value: 5356 },
  { label: "已領養狗狗", value: 1926 },
] as const;

function formatDate(value: string | null) {
  if (!value) return null;
  try {
    return new Intl.DateTimeFormat("zh-HK", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "Asia/Hong_Kong",
    }).format(new Date(value));
  } catch {
    return null;
  }
}

export function ImpactBand({ items, asOf }: { items: PublicImpactItem[]; asOf: string | null }) {
  const asOfLabel = formatDate(asOf);
  const available = asOfLabel
    ? items.filter((item) => item.label === "待領養貓貓" || item.label === "待領養狗狗")
    : [];

  return (
    <section className="impact-section" aria-labelledby="impact-title">
      <div className="public-container impact-shell">
        <div className="impact-intro" data-reveal>
          <p className="home-kicker home-kicker-inverse">公開數據</p>
          <h2 id="impact-title">看得見的工作，查得到的資料。</h2>
        </div>
        <div className="impact-data">
          <dl>
            {[...publishedAdoptions, ...available].map((item, index) => (
              <div key={item.label} data-reveal style={revealOrder(index)}>
                <dt>{item.label}</dt>
                <dd>
                  <span className="impact-figure">{numberFormat.format(item.value)}</span>
                </dd>
              </div>
            ))}
          </dl>
          <p>累計領養數字來自協會原有網站。</p>
          {available.length > 0 ? (
            <p className="impact-current-note">
              <span className="impact-live" aria-hidden="true" />
              待領養數字截至 {asOfLabel}
            </p>
          ) : (
            <p className="impact-current-note">即時待領養數字暫未發佈。</p>
          )}
        </div>
      </div>
    </section>
  );
}
