import { SQL, type TransactionSQL } from "bun";
import { beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

/**
 * Disposable-database acceptance for the round-3 bonded-pair finalisation (task-32).
 *
 * The owned fixture database starts from the real prior migration chain; this file applies the
 * joint-adoption migration to it once (evidence it applies cleanly), then every test seeds
 * synthetic rows and rolls them back so the schema is left in the prior-migrated state.
 * The concurrency pair needs two committed sessions, so those fixtures are committed and
 * deleted again by the test.
 *
 * Enable with:
 *   JOINT_ADOPTION_TEST_DATABASE_URL=postgres://???27.0.0.1:<owned-port>/<db>
 *   JOINT_ADOPTION_TEST_ALLOW_LOCAL_FIXTURES=1
 */
const url = process.env.JOINT_ADOPTION_TEST_DATABASE_URL;
if (url) {
  const parsed = new URL(url);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)) {
    throw new Error("Joint-adoption acceptance needs a loopback disposable database");
  }
}
const enabled = Boolean(url) && process.env.JOINT_ADOPTION_TEST_ALLOW_LOCAL_FIXTURES === "1";

const migrationRoot = new URL("../../../supabase/migrations/", import.meta.url);
const JOINT_MIGRATION = "20261122151000_joint_adoption_finalize.sql";
const migrationText = readFileSync(new URL(JOINT_MIGRATION, migrationRoot), "utf8")
  .replace(/^\uFEFF/, "")
  .replaceAll("\r\n", "\n");

const ACTOR = randomUUID();

// Resolved from the real coordinator_status seed data the migrations install; the canonical keys
// are what the service expects, not fixture-invented keys.
let OUTCOME = "";
let CASE_OPEN = "";
let CASE_APPROVED = "";
let MATCH_APPROVED = "";

type IdRow = { id: string };
type AdoptionRow = {
  id: string;
  animal_id: string;
  joint_position: number | null;
  case_number: string;
  adoption_fee_cents: number | null;
  outcome_status_id: string;
  adoption_case_id: string;
  returned_at: Date | null;
  return_reason: string | null;
};
type AnimalStatusRow = { id: string; status: string };
type MatchRow = { is_approved: boolean; updated_by: string | null };
type CaseRow = {
  status_id: string;
  approved_animal_id: string | null;
  processed: boolean;
  closed_at: Date | null;
};
type AuditRow = {
  detail: {
    jointAdoption?: boolean;
    animalIds?: string[];
    successfulAdoptionIds?: string[];
    matchIds?: string[];
    animalId?: string;
  };
};

function asRows<T>(rows: unknown): T[] {
  return rows as T[];
}

async function captureRefusal(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "message" in error &&
      typeof error.message === "string"
    ) {
      return String(error.message);
    }
    return String(error);
  }
  throw new Error("Expected the database to refuse this call");
}

async function savepoint(tx: TransactionSQL, work: () => Promise<unknown>) {
  const name = "sp_" + randomUUID().replaceAll("-", "");
  await tx.unsafe("savepoint " + name);
  try {
    await work();
  } finally {
    await tx.unsafe("rollback to savepoint " + name);
    await tx.unsafe("release savepoint " + name);
  }
}

async function callAsService<T>(tx: TransactionSQL, work: () => Promise<T>): Promise<T> {
  await tx.unsafe("set local role service_role");
  try {
    return await work();
  } finally {
    try {
      await tx.unsafe("reset role");
    } catch {
      // The RPC aborted the transaction; the caller's savepoint rollback restores both the
      // transaction and the role, so there is nothing left to reset here.
    }
  }
}

type Fixture = {
  caseId: string;
  applicationId: string;
  supporterId: string;
  adopterId: string;
  animals: [string, string];
  matches: [string, string];
};

type FixtureOptions = {
  joint: boolean;
  caseNumber: string;
  markerOverride?: Record<string, unknown>;
  dropDetail?: boolean;
  partnerApproved?: boolean;
  includeIntakeItem?: boolean;
};

async function insertBaseRows(tx: TransactionSQL, applicationId: string, supporterId: string) {
  await tx`insert into public.supporter(id, name, email)
    values (${supporterId}::uuid, 'Synthetic joint adopter', ${supporterId + "@example.invalid"})`;
  await tx`insert into public.adoption_applications(
      id, animal_name, animal_type, applicant_name, phone, email, address, housing_type, reason
    ) values (
      ${applicationId}::uuid, 'Synthetic pair one???蝘??nthetic pair two', 'cat', 'Synthetic Joint',
      '91234567', ${supporterId + "@example.invalid"}, 'Synthetic address', 'flat', 'Synthetic care'
    )`;
}

async function createFixture(tx: TransactionSQL, options: FixtureOptions): Promise<Fixture> {
  const caseId = randomUUID();
  const applicationId = randomUUID();
  const supporterId = randomUUID();
  const adopterId = randomUUID();
  const animals: [string, string] = [randomUUID(), randomUUID()];
  const matches: [string, string] = [randomUUID(), randomUUID()];

  await insertBaseRows(tx, applicationId, supporterId);
  await tx`insert into public.adopter_profile(id, supporter_id, name_english)
    values (${adopterId}::uuid, ${supporterId}::uuid, 'Synthetic')`;
  await tx`insert into public.animals(id, type, name, gender, age, status, publication_state) values
    (${animals[0]}::uuid, 'cat', 'synthetic pair one', 'female', 'adult', 'available', 'published'),
    (${animals[1]}::uuid, 'cat', 'synthetic pair two', 'male', 'adult', 'available', 'published')`;

  const caseMarker =
    options.markerOverride ??
    (options.joint ? { jointAdoption: { animalIds: [animals[0], animals[1]] } } : {});
  await tx`insert into public.adoption_case(
      id, public_application_id, status_id, applicant_name, applicant_phone,
      supporter_id, adopter_profile_id, requested_animal_id, preferences
    ) values (
      ${caseId}::uuid,
      ${options.joint ? applicationId : null}::uuid,
      ${CASE_OPEN}::uuid, 'Synthetic Joint', '91234567',
      ${supporterId}::uuid, ${adopterId}::uuid, null, ${JSON.stringify(caseMarker)}::jsonb
    )`;

  if (options.joint) {
    if (!options.dropDetail) {
      const questionnaire = { jointAdoption: { animalIds: [animals[0], animals[1]] } };
      await tx`insert into public.adoption_application_detail(
          public_application_id, language, preferred_contact_method, window_door_safety,
          household_agreement, daily_schedule, emergency_care_plan, terms_version, questionnaire
        ) values (
          ${applicationId}::uuid, 'zh-HK', 'phone', 'Synthetic safety', 'Synthetic agreement',
          'Synthetic schedule', 'Synthetic emergency plan', 'terms-r3', ${JSON.stringify(questionnaire)}::jsonb
        )`;
    }
    // The public bonded-preference trigger validates the inserted set per statement, so a pair
    // is written in one statement exactly like the public submission path does.
    const preferenceRows = 2;
    await tx`insert into public.adoption_application_animal_preference(
        public_application_id, rank, animal_id, animal_name_snapshot, animal_type_snapshot
      )
      select ${applicationId}::uuid, pair.rank, pair.animal_id, pair.name, 'cat'
      from jsonb_to_recordset(${JSON.stringify(
        Array.from({ length: preferenceRows }, (_, index) => ({
          rank: index + 1,
          animal_id: animals[index],
          name: index === 0 ? "synthetic pair one" : "synthetic pair two",
        })),
      )}::jsonb) as pair(rank integer, animal_id uuid, name text)`;
  }

  await tx`insert into public.animal_match(
      id, adoption_case_id, animal_id, status_id, is_approved
    ) values
    (${matches[0]}::uuid, ${caseId}::uuid, ${animals[0]}::uuid, ${MATCH_APPROVED}::uuid, true),
    (${matches[1]}::uuid, ${caseId}::uuid, ${animals[1]}::uuid, ${MATCH_APPROVED}::uuid,
      ${options.partnerApproved === false ? false : true})`;

  if (options.includeIntakeItem) {
    await tx`insert into public.adoption_intake_item(
        public_application_id, adoption_case_id, lane, due_at
      ) values (${applicationId}::uuid, ${caseId}::uuid, 'new_adoption_application', now())`;
  }

  return { caseId, applicationId, supporterId, adopterId, animals, matches };
}

async function finalizeCall(
  tx: TransactionSQL,
  caseId: string,
  matchId: string,
  caseNumber: string,
): Promise<{ adoption_id: string }[]> {
  return asRows<{ adoption_id: string }>(
    await tx`select public.finalize_successful_adoption(
    ${caseId}::uuid, ${matchId}::uuid, ${OUTCOME}::uuid, ${caseNumber},
    120000, '2026-11-22'::date, '2026-11-29'::date, ${ACTOR}::uuid
  ) as adoption_id`,
  );
}

beforeAll(async () => {
  if (!enabled) return;
  const db = new SQL(url!, { max: 1, prepare: false });
  try {
    const hasJoint = await db`
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'successful_adoption'
        and column_name = 'joint_position'`;
    if (hasJoint.length === 0) {
      // One-time, non-transactional evidence: the migration applies cleanly to the real prior
      // schema. The fixture database is owned by this task and is reset by its owner.
      await db.unsafe(migrationText).simple();
    }
  } finally {
    await db.close();
  }
});

async function insertSharedReferenceRows(tx: SQL | TransactionSQL) {
  const pick = async (category: string, key: string) => {
    const [row] = asRows<IdRow>(
      await tx`
      select id from public.coordinator_status
      where category = ${category} and key = ${key} and is_active`,
    );
    if (!row) throw new Error(`Missing seeded ${category}/${key} status`);
    return row.id;
  };
  OUTCOME = await pick("final_outcome", "adopted");
  CASE_OPEN = await pick("adoption_case", "new");
  CASE_APPROVED = await pick("adoption_case", "approved");
  MATCH_APPROVED = await pick("match", "approved");

  await tx`insert into auth.users(id, email, email_confirmed_at)
    values (${ACTOR}::uuid, ${ACTOR + "@example.invalid"}, now())
    on conflict (id) do nothing`;
  await tx`insert into public.admin_user(auth_user_id, email, role, status)
    values (${ACTOR}::uuid, ${ACTOR + "@example.invalid"}, 'staff', 'active')
    on conflict do nothing`;
}

async function adoptionRows(tx: TransactionSQL, caseId: string): Promise<AdoptionRow[]> {
  return asRows<AdoptionRow>(
    await tx`
    select id, animal_id, joint_position, case_number, adoption_fee_cents, outcome_status_id,
      adoption_case_id, returned_at, return_reason
    from public.successful_adoption
    where adoption_case_id = ${caseId}::uuid
    order by joint_position nulls first, animal_id`,
  );
}

test.skipIf(!enabled)(
  "JOINT: both cats finalised once, no silent single, markers must agree, case number unique, per-animal returns",
  async () => {
    const db = new SQL(url!, { max: 1, prepare: false });
    const rollback = new Error("rollback joint adoption fixtures");
    try {
      await db.begin(async (tx) => {
        await insertSharedReferenceRows(tx);

        // 1. Finalise from the anchor match: two rows, both cats adopted, one audit.
        const pair = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-PAIR-1",
          includeIntakeItem: true,
        });
        const [anchorCall] = await callAsService(tx, () =>
          finalizeCall(tx, pair.caseId, pair.matches[0], "R3-PAIR-1"),
        );
        await tx.unsafe("set constraints all immediate");
        await tx.unsafe("set constraints all deferred");
        const rows = await adoptionRows(tx, pair.caseId);
        expect(rows).toHaveLength(2);
        expect(rows.map((row) => row.joint_position)).toEqual([1, 2]);
        expect(rows[0].animal_id).toBe(pair.animals[0]);
        expect(rows[1].animal_id).toBe(pair.animals[1]);
        expect(rows[0].id).toBe(anchorCall.adoption_id);
        expect(new Set(rows.map((row) => row.case_number))).toEqual(new Set(["R3-PAIR-1"]));
        expect(rows[0].adoption_fee_cents).toBe(120000);
        expect(rows[1].adoption_fee_cents).toBeNull();
        expect(rows.every((row) => row.outcome_status_id === OUTCOME)).toBe(true);
        expect(rows.every((row) => row.adoption_case_id === pair.caseId)).toBe(true);

        const adopted = asRows<AnimalStatusRow>(
          await tx`
          select id, status from public.animals
          where id in (${pair.animals[0]}::uuid, ${pair.animals[1]}::uuid) order by id`,
        );
        expect(adopted.map((row) => row.status)).toEqual(["adopted", "adopted"]);
        const pairMatches = asRows<MatchRow>(
          await tx`
          select is_approved, updated_by from public.animal_match
          where adoption_case_id = ${pair.caseId}::uuid`,
        );
        expect(pairMatches).toHaveLength(2);
        expect(pairMatches.every((row) => row.is_approved && row.updated_by === ACTOR)).toBe(true);
        const pairCase = asRows<CaseRow>(
          await tx`
          select status_id, approved_animal_id, processed, closed_at
          from public.adoption_case where id = ${pair.caseId}::uuid`,
        );
        expect(pairCase[0].status_id).toBe(CASE_APPROVED);
        expect(pairCase[0].approved_animal_id).toBe(pair.animals[0]);
        expect(pairCase[0].processed).toBe(true);
        expect(pairCase[0].closed_at).not.toBeNull();
        expect(
          (
            await tx`select resolved_at from public.adoption_intake_item
            where public_application_id = ${pair.applicationId}::uuid`
          )[0].resolved_at,
        ).not.toBeNull();
        const finalizeAudit = asRows<AuditRow>(
          await tx`
          select detail from public.audit_log
          where action = 'successful_adoption.finalize' and entity_id = ${pair.caseId}`,
        );
        expect(finalizeAudit).toHaveLength(1);
        expect(finalizeAudit[0].detail.jointAdoption).toBe(true);
        expect(finalizeAudit[0].detail.animalIds).toEqual(pair.animals);
        expect(finalizeAudit[0].detail.successfulAdoptionIds).toEqual(rows.map((row) => row.id));
        expect(finalizeAudit[0].detail.matchIds).toEqual(pair.matches);

        // 2. Idempotent: the same placement cannot finalise twice.
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(() =>
              callAsService(tx, () => finalizeCall(tx, pair.caseId, pair.matches[1], "R3-PAIR-1")),
            ),
          ).toContain("Adoption case already finalized");
        });

        // 3. Per-animal return: returning the anchor leaves the partner placement untouched.
        const returned = await callAsService(tx, async () => {
          const [result] = await tx`select public.record_adoption_return_with_audit(
            ${ACTOR}::uuid, ${rows[0].id}::uuid, 'synthetic pair return one'
          ) as value`;
          return result.value as { id: string; returnedAt: string };
        });
        expect(returned.id).toBe(rows[0].id);
        const afterOneReturn = await adoptionRows(tx, pair.caseId);
        expect(afterOneReturn[0].returned_at).not.toBeNull();
        expect(afterOneReturn[1].returned_at).toBeNull();
        const animalsAfterOneReturn = asRows<AnimalStatusRow>(
          await tx`
          select id, status from public.animals
          where id in (${pair.animals[0]}::uuid, ${pair.animals[1]}::uuid) order by id`,
        );
        const statusByAnimal = new Map(
          animalsAfterOneReturn.map((row) => [row.id, row.status] as const),
        );
        expect(pair.animals.map((animalId) => statusByAnimal.get(animalId))).toEqual([
          "available",
          "adopted",
        ]);
        const returnAudit = asRows<AuditRow>(
          await tx`
          select detail from public.audit_log
          where action = 'successful_adoption.return' and entity_id = ${pair.caseId}`,
        );
        expect(returnAudit).toHaveLength(1);
        expect(returnAudit[0].detail.animalId).toBe(pair.animals[0]);

        // The partner row can be returned independently by its own id.
        await callAsService(tx, async () => {
          await tx`select public.record_adoption_return_with_audit(
            ${ACTOR}::uuid, ${rows[1].id}::uuid, 'synthetic pair return two'
          )`;
        });
        const afterBothReturns = await adoptionRows(tx, pair.caseId);
        expect(afterBothReturns.every((row) => row.returned_at !== null)).toBe(true);
        const animalsAfterBothReturns = asRows<AnimalStatusRow>(
          await tx`
          select status from public.animals
          where id in (${pair.animals[0]}::uuid, ${pair.animals[1]}::uuid)`,
        );
        expect(animalsAfterBothReturns.map((row) => row.status)).toEqual([
          "available",
          "available",
        ]);
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(() =>
              callAsService(tx, async () => {
                await tx`select public.record_adoption_return_with_audit(
                  ${ACTOR}::uuid, ${rows[0].id}::uuid, 'third return'
                )`;
              }),
            ),
          ).toContain("Adoption already returned");
        });

        // 4. Finalise from the partner match: anchor id and rank-1 animal still win.
        const pairFromPartner = await createFixture(tx, { joint: true, caseNumber: "R3-PAIR-2" });
        const [partnerCall] = await callAsService(tx, () =>
          finalizeCall(tx, pairFromPartner.caseId, pairFromPartner.matches[1], "R3-PAIR-2"),
        );
        await tx.unsafe("set constraints all immediate");
        await tx.unsafe("set constraints all deferred");
        const partnerRows = await adoptionRows(tx, pairFromPartner.caseId);
        expect(partnerRows[0].id).toBe(partnerCall.adoption_id);
        expect(partnerRows[0].animal_id).toBe(pairFromPartner.animals[0]);
        expect(partnerRows[1].animal_id).toBe(pairFromPartner.animals[1]);

        // 5. Only one approved member: refused, nothing written, case stays open.
        const oneApproved = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-ONE-APPROVED",
          partnerApproved: false,
        });
        let oneApprovedRefusal = "";
        await savepoint(tx, async () => {
          oneApprovedRefusal = await captureRefusal(() =>
            callAsService(tx, () =>
              finalizeCall(tx, oneApproved.caseId, oneApproved.matches[0], "R3-ONE-APPROVED"),
            ),
          );
        });
        expect(oneApprovedRefusal).toContain(
          "Joint adoption requires both animals matched and approved",
        );
        expect(await adoptionRows(tx, oneApproved.caseId)).toHaveLength(0);
        expect(
          (
            await tx`select status_id from public.adoption_case where id = ${oneApproved.caseId}::uuid`
          )[0].status_id,
        ).toBe(CASE_OPEN);

        // 6. Marker agreement: questionnaire vs case vs saved preferences.
        const badQuestionnaire = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-BAD-QUESTIONNAIRE",
        });
        await savepoint(tx, async () => {
          // The public submission trigger only allows a matching questionnaire at insert time;
          // a later edit drifting from the case marker must still be refused at finalisation.
          await tx`update public.adoption_application_detail
            set questionnaire = ${JSON.stringify({ jointAdoption: { animalIds: [randomUUID(), randomUUID()] } })}::jsonb
            where public_application_id = ${badQuestionnaire.applicationId}::uuid`;
          const refusal = await captureRefusal(() =>
            callAsService(tx, () =>
              finalizeCall(
                tx,
                badQuestionnaire.caseId,
                badQuestionnaire.matches[0],
                "R3-BAD-QUESTIONNAIRE",
              ),
            ),
          );
          expect(refusal).toContain("Invalid joint adoption request");
        });
        const missingDetail = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-MISSING-DETAIL",
          dropDetail: true,
        });
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(() =>
              callAsService(tx, () =>
                finalizeCall(
                  tx,
                  missingDetail.caseId,
                  missingDetail.matches[0],
                  "R3-MISSING-DETAIL",
                ),
              ),
            ),
          ).toContain("Invalid joint adoption request");
        });
        const missingPreference = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-MISSING-PREF",
        });
        await savepoint(tx, async () => {
          await tx`delete from public.adoption_application_animal_preference
            where public_application_id = ${missingPreference.applicationId}::uuid and rank = 2`;
          expect(
            await captureRefusal(() =>
              callAsService(tx, () =>
                finalizeCall(
                  tx,
                  missingPreference.caseId,
                  missingPreference.matches[0],
                  "R3-MISSING-PREF",
                ),
              ),
            ),
          ).toContain("Invalid joint adoption request");
        });
        const wrongRanks = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-WRONG-RANKS",
        });
        await savepoint(tx, async () => {
          // Bypass the public submission trigger only to fabricate a rank-1/rank-3 pair.
          await tx.unsafe("set local session_replication_role = replica");
          await tx`delete from public.adoption_application_animal_preference
            where public_application_id = ${wrongRanks.applicationId}::uuid and rank = 2`;
          await tx`insert into public.adoption_application_animal_preference(
              public_application_id, rank, animal_id, animal_name_snapshot, animal_type_snapshot
            ) values (
              ${wrongRanks.applicationId}::uuid, 3, ${wrongRanks.animals[1]}::uuid,
              'synthetic pair two', 'cat'
            )`;
          await tx.unsafe("set local session_replication_role = origin");
          expect(
            await captureRefusal(() =>
              callAsService(tx, () =>
                finalizeCall(tx, wrongRanks.caseId, wrongRanks.matches[0], "R3-WRONG-RANKS"),
              ),
            ),
          ).toContain("Invalid joint adoption request");
        });
        const badCaseMarker = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-BAD-MARKER",
          markerOverride: { jointAdoption: { animalIds: [randomUUID(), randomUUID()] } },
        });
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(() =>
              callAsService(tx, () =>
                finalizeCall(tx, badCaseMarker.caseId, badCaseMarker.matches[0], "R3-BAD-MARKER"),
              ),
            ),
          ).toContain("Invalid joint adoption request");
        });

        // 7. A match from another case cannot be passed for a joint placement.
        const otherPair = await createFixture(tx, { joint: true, caseNumber: "R3-OTHER-MATCH" });
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(() =>
              callAsService(tx, () =>
                finalizeCall(tx, otherPair.caseId, oneApproved.matches[0], "R3-OTHER-MATCH"),
              ),
            ),
          ).toContain("Match does not belong to this joint adoption");
        });

        // 8. Single applications keep the one-row path and stay idempotent.
        const single = await createFixture(tx, { joint: false, caseNumber: "R3-SINGLE-1" });
        const [singleCall] = await callAsService(tx, () =>
          finalizeCall(tx, single.caseId, single.matches[0], "R3-SINGLE-1"),
        );
        await tx.unsafe("set constraints all immediate");
        await tx.unsafe("set constraints all deferred");
        const singleRows = await adoptionRows(tx, single.caseId);
        expect(singleRows).toHaveLength(1);
        expect(singleRows[0].joint_position).toBeNull();
        expect(singleRows[0].adoption_fee_cents).toBe(120000);
        expect(singleRows[0].id).toBe(singleCall.adoption_id);
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(() =>
              callAsService(tx, () =>
                finalizeCall(tx, single.caseId, single.matches[0], "R3-SINGLE-1"),
              ),
            ),
          ).toContain("Adoption case already finalized");
        });

        // 9. Case number is unique across a single and a pair, in both directions.
        const singleReusingPairNumber = await createFixture(tx, {
          joint: false,
          caseNumber: "R3-PAIR-1",
        });
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(() =>
              callAsService(tx, () =>
                finalizeCall(
                  tx,
                  singleReusingPairNumber.caseId,
                  singleReusingPairNumber.matches[0],
                  "R3-PAIR-1",
                ),
              ),
            ),
          ).toContain("successful_adoption_case_number_key");
        });
        const pairReusingSingleNumber = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-SINGLE-1",
        });
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(() =>
              callAsService(tx, () =>
                finalizeCall(
                  tx,
                  pairReusingSingleNumber.caseId,
                  pairReusingSingleNumber.matches[0],
                  "R3-SINGLE-1",
                ),
              ),
            ),
          ).toContain("successful_adoption_case_number_key");
        });

        // 10. Group guard: a hand-written half pair, a deleted half, and an identity move are refused.
        const halfPair = await createFixture(tx, { joint: true, caseNumber: "R3-HALF-PAIR" });
        await savepoint(tx, async () => {
          await tx`insert into public.successful_adoption(
            adoption_case_id, animal_id, joint_position, supporter_id, adopter_profile_id,
            outcome_status_id, case_number, approval_date, approved_by
          ) values (
            ${halfPair.caseId}::uuid, ${halfPair.animals[0]}::uuid, 1,
            ${halfPair.supporterId}::uuid, ${halfPair.adopterId}::uuid,
            ${OUTCOME}::uuid, 'R3-HALF-PAIR', '2026-11-22'::date, ${ACTOR}::uuid
          )`;
          expect(await captureRefusal(() => tx.unsafe("set constraints all immediate"))).toContain(
            "successful_adoption_group_invalid",
          );
        });
        await tx.unsafe("set constraints all deferred");
        const pairForDelete = await createFixture(tx, {
          joint: true,
          caseNumber: "R3-DELETE-HALF",
        });
        const [deleteTargetCall] = await callAsService(tx, () =>
          finalizeCall(tx, pairForDelete.caseId, pairForDelete.matches[0], "R3-DELETE-HALF"),
        );
        await savepoint(tx, async () => {
          await tx`delete from public.successful_adoption
            where adoption_case_id = ${pairForDelete.caseId}::uuid
              and id = ${deleteTargetCall.adoption_id}::uuid`;
          expect(await captureRefusal(() => tx.unsafe("set constraints all immediate"))).toContain(
            "successful_adoption_group_invalid",
          );
        });
        await tx.unsafe("set constraints all deferred");
        await savepoint(tx, async () => {
          expect(
            await captureRefusal(async () => {
              await tx`update public.successful_adoption set joint_position = 1
                where adoption_case_id = ${pairForDelete.caseId}::uuid
                  and joint_position = 2`;
            }),
          ).toContain("successful_adoption_identity_immutable");
        });

        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await db.close();
    }
  },
  120_000,
);

// --- Committed two-session fixtures for the concurrency controls -----------------------------

const committed = new Map<
  string,
  {
    animals: [string, string];
    applicationId: string;
    supporterId: string;
    adopterId: string;
  }
>();

async function seedCommitted(db: SQL, caseNumber: string) {
  const caseId = randomUUID();
  const applicationId = randomUUID();
  const supporterId = randomUUID();
  const adopterId = randomUUID();
  const animals: [string, string] = [randomUUID(), randomUUID()];
  const matches: [string, string] = [randomUUID(), randomUUID()];
  committed.set(caseId, { animals, applicationId, supporterId, adopterId });
  await db`insert into public.supporter(id, name, email)
    values (${supporterId}::uuid, 'Synthetic race adopter', ${supporterId + "@example.invalid"})`;
  await db`insert into public.adopter_profile(id, supporter_id, name_english)
    values (${adopterId}::uuid, ${supporterId}::uuid, 'Synthetic')`;
  await db`insert into public.animals(id, type, name, gender, age, status, publication_state) values
    (${animals[0]}::uuid, 'cat', 'race pair one', 'female', 'adult', 'available', 'published'),
    (${animals[1]}::uuid, 'cat', 'race pair two', 'male', 'adult', 'available', 'published')`;
  await db`insert into public.adoption_applications(
      id, animal_name, animal_type, applicant_name, phone, email, address, housing_type, reason
    ) values (
      ${applicationId}::uuid, 'race pair one and race pair two', 'cat', 'Synthetic Race',
      '91234567', ${supporterId + "@example.invalid"}, 'Synthetic address', 'flat', 'Synthetic care'
    )`;
  await db`insert into public.adoption_application_detail(
      public_application_id, language, preferred_contact_method, window_door_safety,
      household_agreement, daily_schedule, emergency_care_plan, terms_version, questionnaire
    ) values (
      ${applicationId}::uuid, 'zh-HK', 'phone', 'Synthetic safety', 'Synthetic agreement',
      'Synthetic schedule', 'Synthetic emergency plan', 'terms-r3',
      ${JSON.stringify({ jointAdoption: { animalIds: [animals[0], animals[1]] } })}::jsonb
    )`;
  await db`insert into public.adoption_application_animal_preference(
      public_application_id, rank, animal_id, animal_name_snapshot, animal_type_snapshot
    ) values
    (${applicationId}::uuid, 1, ${animals[0]}::uuid, 'race pair one', 'cat'),
    (${applicationId}::uuid, 2, ${animals[1]}::uuid, 'race pair two', 'cat')`;
  await db`insert into public.adoption_case(
      id, public_application_id, status_id, applicant_name, applicant_phone,
      supporter_id, adopter_profile_id, requested_animal_id, preferences
    ) values (
      ${caseId}::uuid, ${applicationId}::uuid, ${CASE_OPEN}::uuid, 'Synthetic Race', '91234567',
      ${supporterId}::uuid, ${adopterId}::uuid, null,
      ${JSON.stringify({ jointAdoption: { animalIds: [animals[0], animals[1]] } })}::jsonb
    )`;
  await db`insert into public.animal_match(
      id, adoption_case_id, animal_id, status_id, is_approved
    ) values
    (${matches[0]}::uuid, ${caseId}::uuid, ${animals[0]}::uuid, ${MATCH_APPROVED}::uuid, true),
    (${matches[1]}::uuid, ${caseId}::uuid, ${animals[1]}::uuid, ${MATCH_APPROVED}::uuid, true)`;
  return { caseId, applicationId, supporterId, adopterId, animals, matches };
}

async function cleanupCommitted(db: SQL) {
  for (const [caseId, fixture] of committed) {
    await db`delete from public.audit_log where entity_id = ${caseId}`;
    await db`delete from public.audit_log where entity_id in (
      select id::text from public.successful_adoption where adoption_case_id = ${caseId}::uuid)`;
    await db`delete from public.coordinator_status_history where entity_id = ${caseId}::uuid`;
    await db`delete from public.adoption_intake_item where adoption_case_id = ${caseId}::uuid`;
    await db`delete from public.successful_adoption where adoption_case_id = ${caseId}::uuid`;
    await db`delete from public.animal_match where adoption_case_id = ${caseId}::uuid`;
    await db`delete from public.adoption_case where id = ${caseId}::uuid`;
    await db`delete from public.adoption_application_animal_preference where public_application_id = ${fixture.applicationId}::uuid`;
    await db`delete from public.adoption_application_detail where public_application_id = ${fixture.applicationId}::uuid`;
    await db`delete from public.adoption_applications where id = ${fixture.applicationId}::uuid`;
    await db`delete from public.adopter_profile where supporter_id = ${fixture.supporterId}::uuid`;
    await db`delete from public.supporter where id = ${fixture.supporterId}::uuid`;
    for (const animalId of fixture.animals) {
      await db`delete from public.audit_log where entity_id = ${animalId}`;
      await db`delete from public.animals where id = ${animalId}::uuid`;
    }
  }
  committed.clear();
}

test.skipIf(!enabled)(
  "RACE: opposite anchors serialise on the case and approval is read after the match lock",
  async () => {
    const db = new SQL(url!, { max: 1, prepare: false });
    const dbA = new SQL(url!, { max: 1, prepare: false });
    const dbB = new SQL(url!, { max: 1, prepare: false });
    try {
      // Committed reference rows: the two sessions below must see the same actor and statuses.
      await insertSharedReferenceRows(db);
      const fixture = await seedCommitted(db, "R3-RACE-1");
      const caseNumber = "R3-RACE-1";

      let releaseFirst = () => {};
      const firstHeld = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      let firstError: unknown;
      const first = dbA
        .begin(async (tx) => {
          const [row] = await tx`select public.finalize_successful_adoption(
            ${fixture.caseId}::uuid, ${fixture.matches[0]}::uuid, ${OUTCOME}::uuid, ${caseNumber},
            120000, '2026-11-22'::date, '2026-11-29'::date, ${ACTOR}::uuid) as id`;
          expect(row.id).toBeTruthy();
          await firstHeld;
        })
        .catch((error) => {
          firstError = error;
        });

      // Give the first session time to take the case lock.
      await Bun.sleep(400);
      const second = captureRefusal(() =>
        dbB.begin(async (tx) => {
          await tx`select public.finalize_successful_adoption(
            ${fixture.caseId}::uuid, ${fixture.matches[1]}::uuid, ${OUTCOME}::uuid, ${caseNumber},
            120000, '2026-11-22'::date, '2026-11-29'::date, ${ACTOR}::uuid)`;
        }),
      );
      await Bun.sleep(400);
      releaseFirst();
      await first;
      expect(firstError).toBeUndefined();
      expect(await second).toContain("Adoption case already finalized");
      const rows = asRows<{ id: string; joint_position: number | null }>(
        await db`
        select id, joint_position from public.successful_adoption
        where adoption_case_id = ${fixture.caseId}::uuid order by joint_position`,
      );
      expect(rows).toHaveLength(2);
      const statuses = asRows<AnimalStatusRow>(
        await db`select status from public.animals
        where id in (${fixture.animals[0]}::uuid, ${fixture.animals[1]}::uuid) order by id`,
      );
      expect(statuses.map((row) => row.status)).toEqual(["adopted", "adopted"]);
    } finally {
      await cleanupCommitted(db);
      await Promise.all([db.close(), dbA.close(), dbB.close()]);
    }
  },
  120_000,
);

test.skipIf(!enabled)(
  "RACE: a concurrent de-approval commits before approval is read, so no half placement is written",
  async () => {
    const db = new SQL(url!, { max: 1, prepare: false });
    const dbA = new SQL(url!, { max: 1, prepare: false });
    const dbB = new SQL(url!, { max: 1, prepare: false });
    const rollback = new Error("rollback race fixtures");
    try {
      await db.begin(async (tx) => {
        await insertSharedReferenceRows(tx);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
    try {
      const fixture = await seedCommitted(db, "R3-RACE-2");
      let releaseFirst = () => {};
      const firstHeld = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      let locked = false;
      const first = dbA
        .begin(async (tx) => {
          // Hold both match locks the way finalise does, then de-approve the partner.
          await tx`select id from public.animal_match
            where adoption_case_id = ${fixture.caseId}::uuid order by animal_id for update`;
          locked = true;
          await firstHeld;
          await tx`update public.animal_match set is_approved = false
            where id = ${fixture.matches[1]}::uuid`;
        })
        .catch((error) => {
          throw error;
        });

      while (!locked) await Bun.sleep(25);
      const second = captureRefusal(() =>
        dbB.begin(async (tx) => {
          await tx`select public.finalize_successful_adoption(
            ${fixture.caseId}::uuid, ${fixture.matches[0]}::uuid, ${OUTCOME}::uuid, 'R3-RACE-2',
            120000, '2026-11-22'::date, '2026-11-29'::date, ${ACTOR}::uuid)`;
        }),
      );
      await Bun.sleep(400);
      releaseFirst();
      await first;
      expect(await second).toContain("Joint adoption requires both animals matched and approved");
      expect(
        (
          await db`select count(*)::int as n from public.successful_adoption
          where adoption_case_id = ${fixture.caseId}::uuid`
        )[0].n,
      ).toBe(0);
    } finally {
      await cleanupCommitted(db);
      await Promise.all([db.close(), dbA.close(), dbB.close()]);
    }
  },
  120_000,
);
