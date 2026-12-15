import { describe, expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import type { AdoptionIntakeItem } from "../../../lib/adoptions/types";
import { renderAdminInChinese, renderAdminInEnglish } from "../i18n/testing";

const realReactRouter = await import("@tanstack/react-router");
const realReactQuery = await import("@tanstack/react-query");

type MockLinkProps = {
  children: ReactNode;
  className?: string;
  params?: Record<string, string>;
  to: string;
};

mock.module("@tanstack/react-router", () => ({
  ...realReactRouter,
  Link: ({ children, className, params, to }: MockLinkProps) => {
    const href = params
      ? Object.entries(params).reduce((path, [key, value]) => path.replace(`$${key}`, value), to)
      : to;
    return (
      <a data-router-link="true" href={href} className={className}>
        {children}
      </a>
    );
  },
}));

let intakeError: Error | null = null;
let intakeItems: AdoptionIntakeItem[] = [];

mock.module("@tanstack/react-query", () => ({
  ...realReactQuery,
  useQuery: () => ({
    data: intakeError ? undefined : { items: intakeItems, total: intakeItems.length },
    error: intakeError,
    isLoading: false,
    isFetching: false,
    refetch: () => {},
  }),
}));

const { IntakeInbox } = await import("./IntakeInbox");

const render = () => renderAdminInChinese(<IntakeInbox />);

describe("IntakeInbox", () => {
  test("renders the inbox", () => {
    expect(render()).toContain("申請收件箱");
  });

  test("shows a retry instead of a false empty state when the query fails", () => {
    // The old ad-hoc alert appended the raw error.message, and separately the
    // items.length === 0 branch still rendered "沒有符合篩選的收件箱項目"
    // right below it -- a failure asserted as a confirmed empty inbox.
    intakeError = new Error("boom");
    const markup = render();
    expect(markup).toContain("無法載入收件箱");
    expect(markup).not.toContain("沒有符合篩選的收件箱項目");
    expect(markup).not.toContain("boom");
    intakeError = null;
  });

  test("stays compact and shows the animal name when the ranked list is empty", () => {
    intakeItems = [
      {
        id: "intake-1",
        publicApplicationId: "PA-1",
        adoptionCaseId: null,
        lane: "new_adoption_application",
        urgency: "high",
        dueAt: "2026-10-01T02:30:00Z",
        createdAt: "2026-09-30T02:30:00Z",
        resolvedAt: null,
        summary: { applicantName: "Ada", animalName: "小白" },
      },
    ];
    try {
      const markup = renderAdminInEnglish(<IntakeInbox />);
      expect(markup).toContain("Show filters");
      expect(markup).toContain('aria-expanded="false"');
      expect(markup).toContain("小白");
      expect(markup).toContain("1 Oct 2026 (Thu)");
    } finally {
      intakeItems = [];
    }
  });
});
