-- One round trip for the admin content page and its three overview totals. The totals preserve
-- the existing service semantics: published/draft override status while keeping an optional
-- type filter, and rescue stories override type while keeping an optional status filter.
create or replace function public.read_content_admin_page(p_filters jsonb default '{}'::jsonb)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
 with base as materialized (
 select item.* from public.content_item item
 where (p_filters->>'q' is null or strpos(lower(item.title||' '||coalesce(item.summary,'')),lower(p_filters->>'q'))>0)
 and (p_filters->>'publishedFrom' is null or item.published_at >= ((p_filters->>'publishedFrom')::date::timestamp at time zone 'Asia/Hong_Kong'))
 and (p_filters->>'publishedTo' is null or item.published_at < (((p_filters->>'publishedTo')::date + 1)::timestamp at time zone 'Asia/Hong_Kong'))
 and (p_filters->>'mapVisibility' is null or exists (select 1 from public.rescue_story_profile p where p.content_item_id=item.id and p.show_on_map = ((p_filters->>'mapVisibility')='on')))
 and (p_filters->>'hasUpdate' is null or (case when (p_filters->>'hasUpdate')='yes' then exists (select 1 from public.story_update u where u.content_item_id=item.id) else not exists (select 1 from public.story_update u where u.content_item_id=item.id) end))
 and (p_filters->>'draftState' is null or exists (select 1 from public.recipient_notification_draft d where d.content_item_id=item.id and d.status=p_filters->>'draftState'))
 and ((p_filters->>'animalType' is null and p_filters->>'publicStatus' is null and p_filters->>'rescueRegion' is null) or exists(select 1 from public.rescue_story_profile profile where profile.content_item_id=item.id
 and (p_filters->>'animalType' is null or profile.animal_type=p_filters->>'animalType')
 and (p_filters->>'publicStatus' is null or profile.public_status=p_filters->>'publicStatus')
 and (p_filters->>'rescueRegion' is null or profile.rescue_region=p_filters->>'rescueRegion')))
 ), filtered as (
 select item.* from base item
 where (p_filters->>'type' is null or item.type=p_filters->>'type')
 and (p_filters->>'status' is null or item.status=p_filters->>'status')
 ), page as (
 select item.* from filtered item order by item.updated_at desc,item.id
 limit least(50,greatest(1,coalesce((p_filters->>'pageSize')::int,25)))
 offset (greatest(1,coalesce((p_filters->>'page')::int,1))-1)*least(50,greatest(1,coalesce((p_filters->>'pageSize')::int,25)))
 ), snapshots as (
 select item.id,item.updated_at,jsonb_build_object(
 'content',to_jsonb(item)-'body'-'seo_title'-'seo_description'-'og_title'-'og_description',
 'profile',(select to_jsonb(profile) from public.rescue_story_profile profile where profile.content_item_id=item.id),
 'updates',case when latest.id is null then '[]'::jsonb else jsonb_build_array(to_jsonb(latest)-'body') end,
 'media',case when cover.id is null then '[]'::jsonb else jsonb_build_array(to_jsonb(cover)) end
 ) as snapshot
 from page item
 left join lateral (select u.* from public.story_update u where u.content_item_id=item.id and u.is_authoring_active and u.visibility='public' order by u.occurred_at desc,u.id limit 1) latest on true
 left join lateral (select m.* from public.content_media m where m.content_item_id=item.id
 and (m.story_update_id is null or exists (select 1 from public.story_update u where u.id=m.story_update_id and u.content_item_id=item.id and u.is_authoring_active and u.visibility='public'))
 and (m.id=item.cover_media_id or m.is_cover)
 order by (m.id=item.cover_media_id) desc nulls last,m.sort_order,m.created_at,m.id limit 1) cover on true
 ), summary as (
 select
 count(*) filter (where item.status='published' and (p_filters->>'type' is null or item.type=p_filters->>'type'))::bigint as published,
 count(*) filter (where item.status='draft' and (p_filters->>'type' is null or item.type=p_filters->>'type'))::bigint as drafts,
 count(*) filter (where item.type='rescue_story' and (p_filters->>'status' is null or item.status=p_filters->>'status'))::bigint as rescue_stories
 from base item
 ) select jsonb_build_object(
 'total',(select count(*) from filtered),
 'rows',coalesce((select jsonb_agg(snapshot order by updated_at desc,id) from snapshots),'[]'::jsonb),
 'summary',(select jsonb_build_object('published',published,'drafts',drafts,'rescueStories',rescue_stories) from summary)
 )
$$;
revoke all on function public.read_content_admin_page(jsonb) from public,anon,authenticated;
grant execute on function public.read_content_admin_page(jsonb) to service_role;
