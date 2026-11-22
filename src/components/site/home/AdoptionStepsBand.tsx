import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { revealOrder } from "../revealOnScroll";
import { HomeSectionHeading } from "./HomeSectionHeading";

const STEPS: [string, string, string][] = [
  ["01", "瀏覽動物", "按種類與年齡了解目前公開的貓狗資料。"],
  ["02", "加入候選名單", "加入並排列最多三隻候選動物。"],
  ["03", "提交申請及家訪資料", "完成七步申請、相片上載與驗證。"],
  ["04", "配對、見面及領養", "由團隊跟進評估、見面安排及負責任配對。"],
];

/**
 * Ported from hkscdagpt app/page.tsx (steps-section). The wording about going to
 * the existing site is dropped: the shortlist and the seven-step application are
 * same-origin after the merge.
 *
 * The standfirst is gone too. It repeated what the steps and the instructions
 * link already say, and the homepage reads better without a second paragraph of
 * process detail above the steps themselves.
 */
export function AdoptionStepsBand() {
  return (
    <section className="section steps-section" aria-labelledby="steps-title">
      <div className="public-container">
        <HomeSectionHeading
          id="steps-title"
          kicker="領養流程一覽"
          title="由認識牠到接牠回家，四個步驟。"
          action={
            <Link className="button button-primary button-arrow" to="/adoption/instructions">
              了解完整領養流程
              <ArrowRight aria-hidden="true" />
            </Link>
          }
        />
        <ol className="steps-grid">
          {STEPS.map(([number, title, description], index) => (
            <li key={number} data-reveal style={revealOrder(index)}>
              <span className="steps-marker" aria-hidden="true" />
              <span className="steps-number">{number}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
