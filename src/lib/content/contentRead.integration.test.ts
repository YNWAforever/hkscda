import { SQL } from "bun";
import { expect, test } from "bun:test";
const url = process.env.CMS_LIFECYCLE_TEST_DATABASE_URL;
if (url) {
  const target = new URL(url);
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    target.search ||
    target.hash
  )
    throw new Error(
      "Read acceptance requires explicit loopback Postgres without routing overrides",
    );
}
const enabled = Boolean(url) && process.env.CMS_LIFECYCLE_TEST_ALLOW_LOCAL_FIXTURES === "1";
test.skipIf(!enabled)(
  "1201 profiles remain complete; hundred-update histories are bounded and pageable",
  async () => {
    const db = new SQL(url!);
    const marker = `cms-read-${crypto.randomUUID()}`;
    const rollback = new Error("synthetic rollback");
    try {
      await db.begin(async (tx) => {
        await tx`insert into public.content_item(slug,type,title,summary,status,published_at) select ${marker}||'-'||n,'rescue_story',${marker},'Synthetic bounded read fixture','published',now() from generate_series(1,1201) n`;
        await tx`insert into public.rescue_story_profile(content_item_id,animal_type,public_status,rescue_region) select id,'cat','rescued',${marker} from public.content_item where title=${marker}`;
        await tx`insert into public.story_update(content_item_id,kind,title,body,occurred_at) select item.id,'general','Synthetic update '||n,repeat('Large synthetic update body ',100),now()-n*interval '1 minute' from public.content_item item cross join generate_series(1,100) n where item.title=${marker}`;
        await tx`insert into public.content_media(content_item_id,storage_path,alt_text,is_cover) select item.id,item.id::text||'/'||n||'.jpg','Synthetic image',n=1 from public.content_item item cross join generate_series(1,100) n where item.title=${marker}`;
        await tx`insert into public.recipient_notification_draft(story_update_id,content_item_id,channel,recipient_name,recipient_contact,body) select distinct on (update_row.content_item_id) update_row.id,update_row.content_item_id,'email','Synthetic','synthetic@example.test','Synthetic notification body' from public.story_update update_row join public.content_item item on item.id=update_row.content_item_id where item.title=${marker}`;
        const filters = {
          rescueRegion: marker,
          animalType: "cat",
          publishedFrom: "2000-01-01",
          publishedTo: "2999-12-31",
          mapVisibility: "off",
          hasUpdate: "yes",
          draftState: "draft",
          page: 25,
          pageSize: 50,
        };
        const [page] =
          await tx`select public.read_content_admin_summaries(${filters}::jsonb) as result`;
        expect(page.result.total).toBe(1201);
        expect(page.result.rows).toHaveLength(1);
        expect(page.result.rows[0].updates).toHaveLength(1);
        expect(page.result.rows[0].media).toHaveLength(1);
        expect(page.result.rows[0].updates[0].body).toBeUndefined();

        const mapOnFilters = { rescueRegion: marker, mapVisibility: "on" };
        const [mapOn] =
          await tx`select public.read_content_admin_summaries(${mapOnFilters}::jsonb) as result`;
        expect(mapOn.result.total).toBe(0);
        const noUpdatesFilters = { rescueRegion: marker, hasUpdate: "no" };
        const [noUpdates] =
          await tx`select public.read_content_admin_summaries(${noUpdatesFilters}::jsonb) as result`;
        expect(noUpdates.result.total).toBe(0);
        const beforeRangeFilters = { rescueRegion: marker, publishedTo: "2000-01-01" };
        const [beforeRange] =
          await tx`select public.read_content_admin_summaries(${beforeRangeFilters}::jsonb) as result`;
        expect(beforeRange.result.total).toBe(0);
        const unmatchedDraftFilters = { rescueRegion: marker, draftState: "sent_manually" };
        const [unmatchedDraft] =
          await tx`select public.read_content_admin_summaries(${unmatchedDraftFilters}::jsonb) as result`;
        expect(unmatchedDraft.result.total).toBe(0);

        const contentId = page.result.rows[0].content.id;
        const [first] =
          await tx`select public.read_content_authoring_detail(${contentId}::uuid,1) as result`;
        const [second] =
          await tx`select public.read_content_authoring_detail(${contentId}::uuid,2) as result`;
        expect(first.result.updates).toHaveLength(21);
        expect(first.result.media).toHaveLength(21);
        expect(first.result.updates[0].body).toBeUndefined();
        expect(second.result.updates[0].id).not.toBe(first.result.updates[0].id);
        const [last] =
          await tx`select public.read_content_authoring_detail(${contentId}::uuid,5) as result`;
        expect(last.result.updates).toHaveLength(20);
        const [plan] =
          await tx`explain (analyze,buffers,format json) select public.read_content_admin_summaries(${filters}::jsonb)`;
        expect(plan).toBeDefined();
        for (const role of ["anon", "authenticated"]) {
          const [access] =
            await tx`select has_function_privilege(${role},'public.read_content_authoring_detail(uuid,integer)','EXECUTE') as allowed`;
          expect(access.allowed).toBe(false);
        }
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await db.close();
    }
  },
  60000,
);

test.skipIf(!enabled)(
  "published-date filters are Hong Kong calendar days, not UTC days",
  async () => {
    const db = new SQL(url!);
    const marker = `cms-read-hk-${crypto.randomUUID()}`;
    const rollback = new Error("synthetic rollback");
    try {
      await db.begin(async (tx) => {
        // 07:30 on 25 Nov in Hong Kong is still 24 Nov in UTC.
        await tx`insert into public.content_item(slug,type,title,summary,status,published_at) values (${marker},'rescue_story',${marker},'Synthetic HK day fixture','published','2026-11-24T23:30:00Z')`;
        await tx`insert into public.rescue_story_profile(content_item_id,animal_type,public_status,rescue_region) select id,'cat','rescued',${marker} from public.content_item where title=${marker}`;
        const count = async (filters: Record<string, string>) => {
          const [row] =
            await tx`select public.read_content_admin_summaries(${{ rescueRegion: marker, ...filters }}::jsonb) as result`;
          return row.result.total as number;
        };
        expect(await count({ publishedFrom: "2026-11-25" })).toBe(1);
        expect(await count({ publishedTo: "2026-11-25" })).toBe(1);
        expect(await count({ publishedTo: "2026-11-24" })).toBe(0);
        expect(await count({ publishedFrom: "2026-11-26" })).toBe(0);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await db.close();
    }
  },
  60000,
);
