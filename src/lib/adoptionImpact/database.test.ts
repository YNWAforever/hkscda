import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";

/**
 * Real-database acceptance for the association-provided monthly figures. It only runs
 * against an explicitly configured, disposable loopback database, like the other CMS
 * integration tests.
 */
const databaseUrl = process.env.ADOPTION_IMPACT_TEST_DATABASE_URL;
const enabled =
  Boolean(databaseUrl) && process.env.ADOPTION_IMPACT_TEST_ALLOW_LOCAL_FIXTURES === "1";
if (databaseUrl) {
  const target = new URL(databaseUrl);
  if (target.search || target.hash)
    throw new Error("Adoption impact URL must not contain connection-routing overrides");
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    !["postgres:", "postgresql:"].includes(target.protocol)
  ) {
    throw new Error(
      "Adoption impact integration requires an explicitly configured loopback Postgres target",
    );
  }
}

const actor = crypto.randomUUID();
const stranger = crypto.randomUUID();
const months = ["1999-12-01", "2000-01-01"];
let db: SQL;

function isDefined() {
  if (!enabled || !databaseUrl) throw new Error("Adoption impact database test not enabled");
  return databaseUrl;
}

async function upsert(month: string, count: number, expectedVersion: number) {
  const [row] = await db`
    select public.upsert_adoption_impact_month_with_audit(
      ${actor}::uuid, ${month}::date, ${count}, ${expectedVersion}
    ) as result`;
  return row.result as { month: string; count: number; version: number };
}

async function remove(month: string, expectedVersion: number) {
  const [row] = await db`
    select public.delete_adoption_impact_month_with_audit(
      ${actor}::uuid, ${month}::date, ${expectedVersion}
    ) as result`;
  return row.result as { month: string; version: number };
}

async function expectRefusal(promise: PromiseLike<unknown>, code: string) {
  try {
    await promise;
  } catch (error) {
    expect((error as { errno?: string }).errno).toBe(code);
    return;
  }
  throw new Error("Expected the database to refuse this write");
}

async function cleanupMonths() {
  await db`delete from public.audit_log
    where entity = 'adoption_impact_month'
      and entity_id in (${months[0]}, ${months[1]})`;
  await db`delete from public.adoption_impact_months
    where month in (${months[0]}::date, ${months[1]}::date)`;
}

describe.skipIf(!enabled)("adoption impact months isolated database acceptance", () => {
  beforeAll(async () => {
    db = new SQL(isDefined());
    await cleanupMonths();
    await db`insert into auth.users(id,email) values(${actor}::uuid, ${`adoption-impact-${actor}@example.invalid`})`;
    await db`insert into public.admin_user(auth_user_id,email,role,status) values(${actor}::uuid, ${`adoption-impact-${actor}@example.test`}, 'staff', 'active')`;
    await db`insert into auth.users(id,email) values(${stranger}::uuid, ${`adoption-impact-${stranger}@example.invalid`})`;
    await db`insert into public.admin_user(auth_user_id,email,role,status) values(${stranger}::uuid, ${`adoption-impact-${stranger}@example.test`}, 'treasurer', 'active')`;
  });

  afterAll(async () => {
    if (!db) return;
    await cleanupMonths();
    for (const id of [actor, stranger]) {
      await db`delete from public.audit_log where actor_user_id = ${id}::uuid`;
      await db`delete from public.admin_user where auth_user_id = ${id}::uuid`;
      await db`delete from auth.users where id = ${id}::uuid`;
    }
    await db.close();
  });

  test("inserts and updates one month with an atomic audit entry", async () => {
    const created = await upsert(months[0]!, 12, 0);
    expect(created).toMatchObject({ month: months[0], count: 12, version: 1 });
    const [row] =
      await db`select count, version from public.adoption_impact_months where month = ${months[0]}::date`;
    expect(row).toEqual({ count: 12, version: 1 });

    const updated = await upsert(months[0]!, 15, 1);
    expect(updated).toMatchObject({ count: 15, version: 2 });
    const logs = (await db`
        select action, detail from public.audit_log
        where actor_user_id = ${actor}::uuid and entity = 'adoption_impact_month'
          and entity_id = ${months[0]} order by timestamp`) as Array<{
      action: string;
      detail: { previous_count: number | null; count: number };
    }>;
    expect(logs.map((log) => log.action)).toEqual([
      "adoption_impact.month_update",
      "adoption_impact.month_update",
    ]);
    expect(logs[0]!.detail.previous_count).toBeNull();
    expect(logs[1]!.detail).toMatchObject({ previous_count: 12, count: 15 });
  });

  test("refuses stale writes, a stranger and a future month without a partial change", async () => {
    const [before] =
      await db`select count, version from public.adoption_impact_months where month = ${months[0]}::date`;
    await expectRefusal(
      db`select public.upsert_adoption_impact_month_with_audit(${actor}::uuid, ${months[0]}::date, 20, 1)`,
      "40001",
    );
    await expectRefusal(
      db`select public.upsert_adoption_impact_month_with_audit(${stranger}::uuid, ${months[1]}::date, 3, 0)`,
      "42501",
    );
    await expectRefusal(
      db`select public.upsert_adoption_impact_month_with_audit(${actor}::uuid, date_trunc('month', (now() at time zone 'Asia/Hong_Kong') + interval '1 month')::date, 3, 0)`,
      "22023",
    );
    const [after] =
      await db`select count, version from public.adoption_impact_months where month = ${months[0]}::date`;
    expect(after).toEqual(before);
    const [other] =
      await db`select count(*)::int as count from public.adoption_impact_months where month = ${months[1]}::date`;
    expect(other.count).toBe(0);
  });

  test("deletes a month and its row only with the reviewed version", async () => {
    await expectRefusal(remove(months[0]!, 1), "40001");
    const removed = await remove(months[0]!, 2);
    expect(removed).toMatchObject({ month: months[0], version: 2 });
    const [row] =
      await db`select count(*)::int as count from public.adoption_impact_months where month = ${months[0]}::date`;
    expect(row.count).toBe(0);
    const [log] = await db`
        select detail from public.audit_log
        where actor_user_id = ${actor}::uuid and action = 'adoption_impact.month_delete'
          and entity_id = ${months[0]}`;
    expect(log.detail).toMatchObject({ previous_count: 15 });
    await expectRefusal(remove(months[0]!, 2), "P0002");
  });

  test("keeps anon and authenticated outside the table and both RPCs", async () => {
    const [privileges] = await db`
        select
          has_table_privilege('anon', 'public.adoption_impact_months', 'select') as anon_select,
          has_table_privilege('authenticated', 'public.adoption_impact_months', 'insert') as auth_insert,
          has_function_privilege('anon', 'public.upsert_adoption_impact_month_with_audit(uuid,date,integer,integer)', 'execute') as anon_exec,
          has_function_privilege('service_role', 'public.upsert_adoption_impact_month_with_audit(uuid,date,integer,integer)', 'execute') as service_exec`;
    expect(privileges).toEqual({
      anon_select: false,
      auth_insert: false,
      anon_exec: false,
      service_exec: true,
    });
  });
});
