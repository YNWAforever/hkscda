import { SQL } from "bun";
import { expect, test } from "bun:test";

/**
 * Regression coverage for the animal editor's publication/review fixes:
 *   #1  an explicit demo/needs_review finding can no longer be overwritten by the ordinary
 *       one-step publish; save/copy/unpublish carry it forward and the explicit review queue
 *       is the path that lifts it.
 *   #3  the first publication of a revision keeps the source/note the staff member submitted
 *       on the immutable version, even when the revision already had an approved review.
 *   #5  a repeated publish of the same revision is idempotent across separate previews and
 *       distinct actors/sources; only a real live replay ignores the retry's new source, the
 *       losing retry rewrites nothing, and historical duplicate versions are left untouched.
 *
 * Runs against an already-migrated database (the branch migrations are applied by the caller,
 * like the other database suites). Every fixture is created in one transaction and rolled back.
 */
const url = process.env.VOLUNTEER_TEST_DATABASE_URL;
const enabled = Boolean(url) && process.env.VOLUNTEER_TEST_ALLOW_LOCAL_FIXTURES === "1";

function baseBody(name: string) {
  return {
    type: "cat",
    name,
    name_en: null,
    gender: "female",
    age: "2",
    age_en: null,
    description: "synthetic draft",
    description_en: null,
    notes: null,
    notes_en: null,
    status: "available",
    image_url: null,
    draft_image_path: null,
    adoption_eligible: true,
    sponsorship_eligible: false,
    publication_state: "published",
    public_profile: {
      code: null,
      birthday: null,
      neutered: null,
      suitability: null,
      personality: null,
      health: null,
      story: null,
      recordDate: null,
    },
  };
}

test.skipIf(!enabled)(
  "animal demo findings survive revision bumps and repeated publishes stay idempotent",
  async () => {
    const db = new SQL(url!, { max: 1, prepare: false });
    const rollback = new Error("synthetic rollback");
    const actorA = crypto.randomUUID();
    const actorB = crypto.randomUUID();
    const marker = `review-${crypto.randomUUID()}`;
    try {
      await db.begin(async (tx) => {
        for (const [actor, suffix] of [
          [actorA, "a"],
          [actorB, "b"],
        ] as const) {
          await tx`insert into auth.users(id,email,email_confirmed_at) values(${actor}::uuid,${`${marker}-${suffix}@example.invalid`},now())`;
          await tx`insert into public.admin_user(auth_user_id,email,role,status) values(${actor}::uuid,${`${marker}-${suffix}@example.test`},${suffix === "a" ? "staff" : "admin"},'active')`;
        }

        const command = async (actor: string, payload: Record<string, unknown>) =>
          (
            await tx`select public.animal_publication_command(${actor}::uuid,${JSON.stringify(payload)}::jsonb) result`
          )[0].result;
        const recordSourceReview = async (actor: string, payload: Record<string, unknown>) =>
          (
            await tx`select public.record_source_review(${actor}::uuid,${JSON.stringify(payload)}::jsonb) result`
          )[0].result;
        const reviewQueue = async (actor: string, payload: Record<string, unknown>) =>
          (
            await tx`select public.editorial_review_command(${actor}::uuid,${JSON.stringify(payload)}::jsonb) result`
          )[0].result;
        const publishOnce = async (actor: string, payload: Record<string, unknown>) =>
          (
            await tx`select public.publish_animal_publication_once(${actor}::uuid,${JSON.stringify(payload)}::jsonb) result`
          )[0].result;
        const preview = async (actor: string, animal: string) =>
          command(actor, { kind: "preview", animal_id: animal });
        const publish = async (
          actor: string,
          animal: string,
          revision: number,
          source: string,
          note = "",
          previewId?: string,
        ) => {
          const ownPreview = previewId ?? (await preview(actor, animal)).preview_id;
          return publishOnce(actor, {
            kind: "publish",
            animal_id: animal,
            preview_id: ownPreview,
            expected_revision: revision,
            source,
            note,
          });
        };
        const reviewRow = async (animal: string, revision: number) =>
          (
            await tx`select classification,evidence,reviewed_by,reviewed_at
              from public.editorial_content_review
              where entity_kind='animal' and entity_id=${animal}::uuid and revision_key=${String(revision)}`
          )[0] as
            | {
                classification: string;
                evidence: string;
                reviewed_by: string;
                reviewed_at: Date;
              }
            | undefined;
        const count = async (query: Promise<{ count: number }[]>) => (await query)[0].count;
        const save = (actor: string, animal: string, revision: number, name: string) =>
          command(actor, {
            kind: "save",
            animal_id: animal,
            expected_revision: revision,
            body: baseBody(name),
          });

        // #1: a one-step publish of an explicitly demo revision is refused without writing a
        // review/version/audit; save carries the finding to the new revision, and the explicit
        // review queue is the path that lifts it.
        const animalA = crypto.randomUUID();
        await save(actorA, animalA, 0, "Demo lifecycle cat");
        expect(
          (
            await recordSourceReview(actorA, {
              entity_kind: "animal",
              entity_id: animalA,
              expected_revision: "1",
              classification: "demo",
              note: "synthetic demo finding",
            })
          ).kind,
        ).toBe("reviewed");
        await save(actorA, animalA, 1, "Demo lifecycle cat renamed");
        expect(await reviewRow(animalA, 2)).toMatchObject({
          classification: "demo",
          evidence: "synthetic demo finding",
          reviewed_by: actorA,
        });
        expect(
          (
            await tx`select actor_user_id,detail from public.audit_log
              where entity='animal' and entity_id=${animalA} and action='animal.review.carry'`
          )[0],
        ).toMatchObject({
          actor_user_id: actorA,
          detail: { from_revision: 1, revision: 2, classification: "demo" },
        });
        // The ordinary publish confirmation runs inside the publish transaction and refuses
        // before writing the review, the version or the publish audit.
        expect(
          await publish(actorA, animalA, 2, "staff_on_site", "publish confirmation"),
        ).toMatchObject({
          kind: "unpublishable",
          classification: "demo",
          evidence: "synthetic demo finding",
        });
        expect(await reviewRow(animalA, 2)).toMatchObject({
          classification: "demo",
          evidence: "synthetic demo finding",
          reviewed_by: actorA,
        });
        expect(
          await count(
            tx`select count(*)::int count from public.animal_publication_version where animal_id=${animalA}`,
          ),
        ).toBe(0);
        expect(
          await count(
            tx`select count(*)::int count from public.audit_log
              where entity='animal' and entity_id=${animalA} and action='editorial.review'`,
          ),
        ).toBe(1);
        // Explicit review queue lifts the finding. The first publication then keeps the
        // source/note this staff member submitted (audit #3), even though an approved review
        // already existed.
        expect(
          (
            await reviewQueue(actorB, {
              entity_kind: "animal",
              entity_id: animalA,
              revision_key: "2",
              classification: "approved",
              evidence: "explicit synthetic re-review",
            })
          ).kind,
        ).toBe("reviewed");
        const publishedA = await publish(
          actorA,
          animalA,
          2,
          "staff_on_site",
          "synthetic publish note",
        );
        expect(publishedA.kind).toBe("published");
        expect(await reviewRow(animalA, 2)).toMatchObject({
          classification: "approved",
          evidence: "職員現場紀錄 · synthetic publish note",
          reviewed_by: actorA,
        });
        expect(
          (
            await tx`select reason,revision::int as revision,published_by from public.animal_publication_version
              where id=${publishedA.version_id}::uuid`
          )[0],
        ).toMatchObject({
          reason: "職員現場紀錄 · synthetic publish note",
          revision: 2,
          published_by: actorA,
        });

        // copy: restoring a version bumps the revision, so an explicit demo finding recorded on
        // the current draft must follow it forward as well.
        const animalB = crypto.randomUUID();
        await save(actorA, animalB, 0, "Copy lifecycle cat");
        const publishedB = await publish(actorA, animalB, 1, "staff_on_site");
        expect(publishedB.kind).toBe("published");
        await save(actorA, animalB, 1, "Copy lifecycle cat edited");
        await recordSourceReview(actorA, {
          entity_kind: "animal",
          entity_id: animalB,
          expected_revision: "2",
          classification: "demo",
          note: "synthetic demo before restore",
        });
        expect(
          (
            await command(actorA, {
              kind: "copy",
              animal_id: animalB,
              version_id: publishedB.version_id,
              expected_revision: 2,
            })
          ).kind,
        ).toBe("copied");
        expect(await reviewRow(animalB, 3)).toMatchObject({
          classification: "demo",
          evidence: "synthetic demo before restore",
        });

        // unpublish: withholding a published animal bumps the draft revision too.
        const animalC = crypto.randomUUID();
        await save(actorA, animalC, 0, "Unpublish lifecycle cat");
        expect((await publish(actorA, animalC, 1, "staff_on_site")).kind).toBe("published");
        await recordSourceReview(actorA, {
          entity_kind: "animal",
          entity_id: animalC,
          expected_revision: "1",
          classification: "demo",
          note: "synthetic demo before withholding",
        });
        expect(
          (
            await tx`select public.unpublish_animal_with_audit(${actorA}::uuid,${animalC}::uuid,1) result`
          )[0].result,
        ).toEqual({
          kind: "visibility",
          publication_state: "unpublished",
          revision: 2,
        });
        expect(await reviewRow(animalC, 2)).toMatchObject({
          classification: "demo",
          evidence: "synthetic demo before withholding",
        });
        expect(await publish(actorA, animalC, 2, "staff_on_site")).toMatchObject({
          kind: "unpublishable",
          classification: "demo",
        });

        // A flag recorded after the editor created its preview (separate review command
        // interleaving) is respected by the publish transaction too.
        const animalF = crypto.randomUUID();
        await save(actorA, animalF, 0, "Interleaved review cat");
        const interleavedPreview = await preview(actorA, animalF);
        await recordSourceReview(actorB, {
          entity_kind: "animal",
          entity_id: animalF,
          expected_revision: "1",
          classification: "needs_review",
          note: "synthetic interleaved finding",
        });
        expect(
          await publishOnce(actorA, {
            kind: "publish",
            animal_id: animalF,
            preview_id: interleavedPreview.preview_id,
            expected_revision: 1,
            source: "staff_on_site",
            note: "",
          }),
        ).toMatchObject({ kind: "unpublishable", classification: "needs_review" });
        expect(
          await count(
            tx`select count(*)::int count from public.animal_publication_version where animal_id=${animalF}`,
          ),
        ).toBe(0);

        // A failed publish (expired preview) writes no review and no audit.
        const animalE = crypto.randomUUID();
        await save(actorA, animalE, 0, "Expired preview cat");
        const expiredPreview = await preview(actorA, animalE);
        await tx`update public.animal_publication_preview
          set expires_at = clock_timestamp() - interval '1 minute'
          where id=${expiredPreview.preview_id}::uuid`;
        expect(
          await publishOnce(actorA, {
            kind: "publish",
            animal_id: animalE,
            preview_id: expiredPreview.preview_id,
            expected_revision: 1,
            source: "staff_on_site",
            note: "",
          }),
        ).toEqual({ kind: "conflict" });
        expect(await reviewRow(animalE, 1)).toBeUndefined();
        expect(
          await count(
            tx`select count(*)::int count from public.audit_log
              where entity='animal' and entity_id=${animalE} and action='editorial.review'`,
          ),
        ).toBe(0);
        expect(
          await count(
            tx`select count(*)::int count from public.animal_publication_version where animal_id=${animalE}`,
          ),
        ).toBe(0);

        // #5: two staff members create separate previews for the same revision. The first
        // confirmation publishes; the second (different actor and source) replays the same
        // immutable version without rewriting its reason, the stored evidence or the audit.
        const animalD = crypto.randomUUID();
        await save(actorA, animalD, 0, "Replay lifecycle cat");
        const previewA = await preview(actorA, animalD);
        const previewB = await preview(actorB, animalD);
        const publishedD = await publishOnce(actorA, {
          kind: "publish",
          animal_id: animalD,
          preview_id: previewA.preview_id,
          expected_revision: 1,
          source: "staff_on_site",
          note: "",
        });
        expect(publishedD.kind).toBe("published");
        const reviewBefore = await reviewRow(animalD, 1);
        expect(reviewBefore).toMatchObject({
          classification: "approved",
          evidence: "職員現場紀錄",
          reviewed_by: actorA,
        });
        // A duplicate version from before this fix: replay must leave it in place.
        await tx`insert into public.animal_publication_version(animal_id,body,revision,published_by,reason,created_at)
          values(${animalD}::uuid,${JSON.stringify(baseBody("Replay lifecycle cat"))}::jsonb,1,${actorB}::uuid,'historical duplicate',clock_timestamp()-interval '1 hour')`;
        // The fake older version must not become the "latest" version the replay answers.
        expect(
          (
            await tx`select id from public.animal_publication_version where animal_id=${animalD}
              order by created_at desc,id desc limit 1`
          )[0].id,
        ).toBe(publishedD.version_id);
        const replayed = await publishOnce(actorB, {
          kind: "publish",
          animal_id: animalD,
          preview_id: previewB.preview_id,
          expected_revision: 1,
          source: "volunteer_report",
          note: "different actor and source on the retry",
        });
        expect(replayed).toEqual({
          kind: "published",
          version_id: publishedD.version_id,
          replayed: true,
        });
        const reviewAfter = await reviewRow(animalD, 1);
        expect(reviewAfter?.classification).toBe(reviewBefore?.classification);
        expect(reviewAfter?.evidence).toBe(reviewBefore?.evidence);
        expect(reviewAfter?.reviewed_by).toBe(reviewBefore?.reviewed_by);
        expect(new Date(reviewAfter?.reviewed_at ?? 0).getTime()).toBe(
          new Date(reviewBefore?.reviewed_at ?? 0).getTime(),
        );
        expect(
          (
            await tx`select reason,published_by from public.animal_publication_version
              where id=${publishedD.version_id}::uuid`
          )[0],
        ).toMatchObject({ reason: "職員現場紀錄", published_by: actorA });
        expect(
          await count(
            tx`select count(*)::int count from public.animal_publication_version where animal_id=${animalD}`,
          ),
        ).toBe(2);
        expect(
          await count(
            tx`select count(*)::int count from public.audit_log
              where entity='animal' and entity_id=${animalD} and action='animal.publish'`,
          ),
        ).toBe(1);
        expect(
          await count(
            tx`select count(*)::int count from public.audit_log
              where entity='animal' and entity_id=${animalD} and action='editorial.review'`,
          ),
        ).toBe(1);

        // The replay is decided from the locked draft revision, never from the client's claim
        // alone: once the draft has moved on, a stale expected revision is a conflict even
        // though the live version still has that revision.
        await save(actorA, animalD, 1, "Replay lifecycle cat edited");
        const stalePreview = await preview(actorB, animalD);
        expect(
          await publishOnce(actorB, {
            kind: "publish",
            animal_id: animalD,
            preview_id: stalePreview.preview_id,
            expected_revision: 1,
            source: "volunteer_report",
            note: "",
          }),
        ).toEqual({ kind: "conflict" });

        // A fresh confirmation of a revision that staff flagged demo/needs_review after it was
        // already published answers unpublishable instead of a false live-replay success; the
        // exact committed-preview retry still recovers its receipt before that gate.
        const animalG = crypto.randomUUID();
        await save(actorA, animalG, 0, "Live flagged cat");
        const livePreview = await preview(actorA, animalG);
        const publishedG = await publishOnce(actorA, {
          kind: "publish",
          animal_id: animalG,
          preview_id: livePreview.preview_id,
          expected_revision: 1,
          source: "staff_on_site",
          note: "",
        });
        expect(publishedG.kind).toBe("published");
        expect(
          (
            await recordSourceReview(actorB, {
              entity_kind: "animal",
              entity_id: animalG,
              expected_revision: "1",
              classification: "needs_review",
              note: "synthetic live finding",
            })
          ).kind,
        ).toBe("reviewed");
        const freshPreview = await preview(actorA, animalG);
        expect(
          await publishOnce(actorA, {
            kind: "publish",
            animal_id: animalG,
            preview_id: freshPreview.preview_id,
            expected_revision: 1,
            source: "volunteer_report",
            note: "fresh confirmation",
          }),
        ).toMatchObject({
          kind: "unpublishable",
          classification: "needs_review",
          evidence: "synthetic live finding",
        });
        expect(await reviewRow(animalG, 1)).toMatchObject({
          classification: "needs_review",
          evidence: "synthetic live finding",
        });
        expect(
          await count(
            tx`select count(*)::int count from public.animal_publication_version where animal_id=${animalG}`,
          ),
        ).toBe(1);
        expect(
          await count(
            tx`select count(*)::int count from public.audit_log
              where entity='animal' and entity_id=${animalG} and action='editorial.review'`,
          ),
        ).toBe(2);
        expect(
          await publishOnce(actorA, {
            kind: "publish",
            animal_id: animalG,
            preview_id: livePreview.preview_id,
            expected_revision: 1,
            source: "staff_on_site",
            note: "lost response retry",
          }),
        ).toEqual({
          kind: "published",
          version_id: publishedG.version_id,
          replayed: true,
        });

        // An unverified actor cannot use the replay path either. Kept last: the SQL exception
        // aborts this transaction, and it must be the real insufficient-privilege error.
        const stranger = crypto.randomUUID();
        let refusedCode: unknown;
        try {
          await publishOnce(stranger, {
            kind: "publish",
            animal_id: animalD,
            preview_id: stalePreview.preview_id,
            expected_revision: 2,
            source: "staff_on_site",
            note: "",
          });
        } catch (error) {
          refusedCode = (error as { errno?: unknown }).errno;
        }
        expect(refusedCode).toBe("42501");

        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await db.close({ timeout: 1 });
    }
  },
  30000,
);
