import { describe, expect, test } from "bun:test";

const path = "supabase/migrations/20261208090000_adoption_impact_months.sql";

describe("adoption impact monthly figures migration", () => {
  test("keeps the table private and writable only through the service role", async () => {
    const sql = await Bun.file(path).text();
    expect(sql).toContain("create table if not exists public.adoption_impact_months");
    expect(sql).toContain("alter table public.adoption_impact_months enable row level security");
    expect(sql).toContain(
      "grant select, insert, update, delete on public.adoption_impact_months to service_role",
    );
    expect(sql).toContain("revoke all on public.adoption_impact_months from anon, authenticated");
    expect(sql).toContain("constraint adoption_impact_months_first_of_month");
    expect(sql).toContain("count between 0 and 100000");
  });

  test("pins both RPCs to the house search_path and records the actor's change", async () => {
    const sql = await Bun.file(path).text();
    expect((sql.match(/security invoker set search_path = public, pg_temp/g) ?? []).length).toBe(2);
    expect(sql).toContain("private.require_content_actor(p_actor_user_id)");
    expect(sql).toContain("'40001'");
    expect(sql).toContain("'P0002'");
    expect(sql).toContain("'adoption_impact.month_update'");
    expect(sql).toContain("'adoption_impact.month_delete'");
    expect(sql).toContain(
      "revoke all on function public.upsert_adoption_impact_month_with_audit(uuid,date,integer,integer)",
    );
    expect(sql).toContain(
      "grant execute on function public.upsert_adoption_impact_month_with_audit(uuid,date,integer,integer)",
    );
    expect(sql).toContain(
      "revoke all on function public.delete_adoption_impact_month_with_audit(uuid,date,integer)",
    );
    expect(sql).toContain(
      "grant execute on function public.delete_adoption_impact_month_with_audit(uuid,date,integer)",
    );
  });

  test("rejects a future month and a non-first-of-month date", async () => {
    const sql = await Bun.file(path).text();
    expect(sql).toContain("Future adoption figures are not accepted");
    expect(sql).toContain("first day of a month");
  });
});
