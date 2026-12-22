import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { VolunteerRecords } from "./VolunteerRecords";
import { VolunteerSessionBrowser } from "./VolunteerSessionBrowser";
import type { VolunteerMe } from "../../../lib/volunteers/policy/booking";
const member: VolunteerMe = {
  profile: { id: "p", display_name: "Member", tier: "regular", status: "active" },
  registrations: [
    {
      id: "registration",
      activity_id: "a",
      status: "approved",
      attendance_status: "not_recorded",
      notes: "private-not-rendered",
      activity: {
        id: "a",
        title: "過往服務的真實名稱",
        starts_at: "2020-01-01T01:00:00Z",
        ends_at: "2020-01-01T03:00:00Z",
        location: "測試貓舍",
      },
    },
  ],
};
test("record keeps actual past title and time, never invents verified attendance", () => {
  const html = renderToStaticMarkup(
    <VolunteerRecords
      me={member}
      mode="record"
      busy={false}
      onCancel={async () => {}}
      onBrowse={() => {}}
    />,
  );
  expect(html).toContain("過往服務的真實名稱");
  expect(html).toContain("測試貓舍");
  expect(html).toContain("尚未核實");
  expect(html).toContain("較早歷史尚待核實");
  expect(html).not.toContain("private-not-rendered");
  expect(html).toContain("—");
  expect(html).not.toContain("取消預約");
  expect(html).not.toContain("申請改期");
});
test("only paginates when there is another page and keeps verified records read-only", () => {
  const render = (historyTotal: number) =>
    renderToStaticMarkup(
      <VolunteerRecords
        me={{ ...member, history_total: historyTotal, page_size: 25 }}
        mode="record"
        busy={false}
        onCancel={async () => {}}
        onBrowse={() => {}}
        onPage={() => {}}
      />,
    );
  expect(render(1)).not.toContain("預約紀錄分頁");
  expect(render(26)).toContain("預約紀錄分頁");
  expect(render(26)).toContain("第 1 頁，共 2 頁");
});
test("booking restrictions are visible even when cancellation is unavailable", () => {
  const registration = member.registrations[0];
  const markup = renderToStaticMarkup(
    <VolunteerRecords
      me={{
        ...member,
        registrations: [
          {
            ...registration,
            attendance_status: "not_marked",
            activity: { ...registration.activity!, starts_at: "2099-05-01T02:00:00Z" },
            actions: { cancel: false, cancel_reason: "cancellation_disabled" },
          },
        ],
      }}
      mode="bookings"
      busy={false}
      onCancel={async () => {}}
      onBrowse={() => {}}
    />,
  );
  expect(markup).toContain("此場次不接受自行取消");
  expect(markup).toContain("尚未核實");
  expect(markup).toContain("disabled");
});
test("empty and loading sessions tell members what they can do next", () => {
  const props = { sessions: [], selected: "", onSelect: () => {}, onRetry: () => {} };
  expect(renderToStaticMarkup(<VolunteerSessionBrowser {...props} loading={false} />)).toContain(
    "先登入及完成身份登記",
  );
  expect(renderToStaticMarkup(<VolunteerSessionBrowser {...props} loading />)).toContain(
    "正在載入服務場次",
  );
});
