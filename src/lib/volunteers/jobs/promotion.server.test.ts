import { expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createVolunteerJobRepository } from "./repository.server";
function clientFor(errors: Array<unknown>) {
  let calls = 0;
  let offset = 0;
  const query = {
    select: () => query,
    eq: () => query,
    gt: () => query,
    order: () => query,
    or: () => query,
    maybeSingle: async () => ({ data: { auth_user_id: "synthetic-admin" }, error: null }),
    limit: async (size: number) => {
      const start = offset;
      offset += size;
      return {
        data: errors.slice(start, offset).map((_, i) => ({
          id: String(start + i),
          updated_at: "2026-09-13T00:00:00Z",
          created_at: "2026-09-13T00:00:00Z",
        })),
        error: null,
      };
    },
  };
  return {
    client: {
      from: () => query,
      rpc: async (name: string) =>
        name === "record_volunteer_promotion_review"
          ? { data: true, error: null }
          : { data: { kind: "updated" }, error: errors[calls++] },
    } as unknown as SupabaseClient,
    calls: () => calls,
  };
}
test("automatic promotion skips expected policy denials and reaches later eligible candidates", async () => {
  const fixture = clientFor([
    { code: "22023", message: "current_terms_required" },
    { code: "22023", message: "volunteer_policy_denied:overlapping_duty" },
    { code: "42501", message: "verified_profile_required" },
    null,
  ]);
  expect(
    await createVolunteerJobRepository(fixture.client, "synthetic-admin").promote(new Date()),
  ).toBe(1);
  expect(fixture.calls()).toBe(4);
});
test("automatic promotion still fails on audit/database errors", async () => {
  const failure = { code: "XX000", message: "synthetic audit failed" },
    fixture = clientFor([failure, null]);
  let thrown: unknown;
  try {
    await createVolunteerJobRepository(fixture.client, "synthetic-admin").promote(new Date());
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBe(failure);
  expect(fixture.calls()).toBe(1);
});

test("promotion reaches an eligible candidate beyond two hundred blocked entries", async () => {
  const fixture = clientFor([
    ...Array.from({ length: 200 }, () => ({ code: "22023", message: "current_terms_required" })),
    null,
  ]);
  expect(
    await createVolunteerJobRepository(fixture.client, "synthetic-admin").promote(new Date()),
  ).toBe(1);
  expect(fixture.calls()).toBe(201);
});

function recordingClient(rpcResults: Array<{ data: unknown; error: unknown }>) {
  const ors: Array<{ filter: string; options: unknown }> = [];
  const rpcs: Array<{ name: string; args: Record<string, unknown> }> = [];
  let served = false;
  const query = {
    select: () => query,
    eq: () => query,
    gt: () => query,
    order: () => query,
    or: (filter: string, options?: unknown) => {
      ors.push({ filter, options });
      return query;
    },
    maybeSingle: async () => ({ data: { auth_user_id: "synthetic-admin" }, error: null }),
    limit: async () => {
      const data = served
        ? []
        : rpcResults.map((_, i) => ({
            id: String(i),
            updated_at: "2026-09-13T00:00:00Z",
            created_at: "2026-09-13T00:00:00Z",
          }));
      served = true;
      return { data, error: null };
    },
  };
  let call = 0;
  return {
    client: {
      from: () => query,
      rpc: async (name: string, args: Record<string, unknown>) => {
        rpcs.push({ name, args });
        if (name === "record_volunteer_promotion_review") return { data: true, error: null };
        return rpcResults[call++] ?? { data: null, error: null };
      },
    } as unknown as SupabaseClient,
    ors,
    rpcs,
  };
}

test("promotion reads only activities whose registration is still open at the job's clock", async () => {
  const now = new Date("2026-11-25T10:00:00.000Z");
  const fixture = recordingClient([]);
  await createVolunteerJobRepository(fixture.client, "synthetic-admin").promote(now);
  expect(fixture.ors).toEqual([
    {
      filter: "registrations_closed_at.is.null,registrations_closed_at.gt.2026-11-25T10:00:00.000Z",
      options: { referencedTable: "activity" },
    },
  ]);
});

test("promotion goes through the registration-close guard RPC and skips a closed activity", async () => {
  const fixture = recordingClient([
    { data: { kind: "registration_closed" }, error: null },
    { data: { kind: "updated" }, error: null },
  ]);
  expect(
    await createVolunteerJobRepository(fixture.client, "synthetic-admin").promote(new Date()),
  ).toBe(1);
  expect(fixture.rpcs.map((r) => r.name)).toEqual([
    "promote_waitlisted_volunteer_registration_with_audit",
    "promote_waitlisted_volunteer_registration_with_audit",
  ]);
  expect(fixture.rpcs[0]?.args).toEqual({
    p_registration_id: "0",
    p_actor_user_id: "synthetic-admin",
    p_expected_updated_at: "2026-09-13T00:00:00Z",
    p_internal_notes: "系統按候補先後及現行政策補位",
  });
});
