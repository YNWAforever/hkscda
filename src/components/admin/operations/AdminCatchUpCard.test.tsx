import { describe, expect, test } from "bun:test";

import type { CatchUpGroupResult, CatchUpResponse } from "../../../lib/admin/catchUp";
import {
  expectNoChineseInCopy,
  expectNoChineseText,
  renderAdminInChinese,
  renderAdminInEnglish,
} from "../i18n/testing";
import { AdminCatchUpCardView } from "./AdminCatchUpCard";
import { catchUpCopy } from "./catchUpCopy";

const LAST_SEEN = "2026-12-19T12:00:00.000Z";

function ready(groups: CatchUpGroupResult[], complete = true): CatchUpResponse {
  return {
    role: "admin",
    status: "ready",
    lastCaughtUpAt: LAST_SEEN,
    checkedAt: "2026-12-20T10:00:00.000Z",
    complete,
    groups,
  };
}

function view(
  response: CatchUpResponse,
  overrides: Partial<Parameters<typeof AdminCatchUpCardView>[0]> = {},
) {
  return (
    <AdminCatchUpCardView
      response={response}
      isFetching={false}
      marking={false}
      markError={false}
      onMark={() => {}}
      onRetry={() => {}}
      {...overrides}
    />
  );
}

describe("AdminCatchUpCard", () => {
  test("English copy contains no Chinese", () => {
    expectNoChineseInCopy(catchUpCopy.en);
  });

  test("shows first-visit baseline guidance and mark control in Chinese", () => {
    const markup = renderAdminInChinese(
      view({
        role: "admin",
        status: "first_visit",
        lastCaughtUpAt: null,
        checkedAt: "2026-12-20T10:00:00.000Z",
        complete: true,
        groups: [],
      }),
    );
    for (const text of ["自上次查看以來", "尚未有查看基準", "標記為已查看", "目前待辦仍列於下方"]) {
      expect(markup, text).toContain(text);
    }
  });

  test("shows role-safe summaries, exact queue links and mark action in English", () => {
    const markup = renderAdminInEnglish(
      view(
        ready([
          { id: "assigned_cases", state: "ready", count: 2 },
          { id: "followups_overdue", state: "ready", count: 1 },
          { id: "payments_waiting", state: "ready", count: 3 },
          { id: "proofs_waiting", state: "ready", count: 1 },
          { id: "content_expired", state: "ready", count: 2 },
          { id: "volunteer_registrations", state: "ready", count: 1 },
          { id: "worked_by_you", state: "ready", count: 4 },
          { id: "setup_health_changes", state: "ready", count: 1 },
        ]),
      ),
    );
    expectNoChineseText(markup);
    for (const text of [
      "Since your last visit",
      "Last marked caught up:",
      "Your assigned adoption cases",
      "2 assigned cases changed",
      "Newly overdue follow-ups",
      "1 follow-up became overdue",
      "New payments to reconcile",
      "3 payments newly need review",
      "New sponsorship proofs",
      "Newly expired content",
      "New volunteer signups",
      "Your completed actions",
      "Setup Health checks changed",
      "Mark caught up",
      'href="/admin/applications?owner=mine"',
      'href="/admin/coordinator/tasks?due=overdue&amp;backlog=case"',
      'href="/admin/payments?backlog=payment"',
      'href="/admin/sponsorships?proof=pending&amp;backlog=proof"',
      'href="/admin/content?quality=expired&amp;backlog=content"',
      'href="/admin/volunteers/tasks?pending_scope=all&amp;backlog=volunteer"',
      'href="/admin/tasks#recent-activity"',
      'href="/admin/setup"',
    ]) {
      expect(markup, text).toContain(text);
    }
  });

  test("shows caught-up state without a redundant mark button", () => {
    const markup = renderAdminInEnglish(view(ready([])));
    expectNoChineseText(markup);
    expect(markup).toContain("You&#x27;re caught up on new changes.");
    expect(markup).not.toContain(">Mark caught up</button>");
  });

  test("shows unavailable categories, retry and disabled mark when incomplete", () => {
    const markup = renderAdminInEnglish(
      view(
        ready(
          [
            { id: "assigned_cases", state: "ready", count: 1 },
            { id: "content_expired", state: "unavailable" },
            { id: "setup_health_changes", state: "unavailable" },
          ],
          false,
        ),
      ),
    );
    expectNoChineseText(markup);
    for (const text of [
      "1 assigned case changed",
      "Newly expired content",
      "Could not check",
      "Some summary sections could not be read. Retry before marking this as caught up.",
      "Retry",
      "Mark caught up",
      'disabled=""',
    ]) {
      expect(markup, text).toContain(text);
    }
  });

  test("shows marking and failure feedback", () => {
    const marking = renderAdminInEnglish(
      view(ready([{ id: "worked_by_you", state: "ready", count: 2 }]), { marking: true }),
    );
    expect(marking).toContain("Marking…");
    const failed = renderAdminInChinese(
      view(ready([{ id: "worked_by_you", state: "ready", count: 2 }]), { markError: true }),
    );
    expect(failed).toContain("未能標記為已查看，請重試。");
  });
});
