-- One-step publishing must not silently overrule an explicit review finding.
--
-- record_source_review records the ordinary "I checked this revision and I am publishing
-- it" confirmation (source preset + optional note). Its previous upsert overwrote whatever
-- classification the review queue had recorded for the revision, so a version explicitly
-- marked demo/needs_review became approved the moment somebody pressed the ordinary publish
-- button. Nothing recorded that this was a re-review: the evidence was replaced and only
-- the publish-facing audit row remained.
--
-- The explicit review paths are now distinct and stay distinct:
--   * this function may record approved for an animal revision that has no review yet, or
--     refresh the evidence of an animal revision that is already approved (the publish
--     transaction calls it for the ordinary confirmation, and the version row must keep the
--     source/note the staff member actually submitted -- audit #3); and
--   * an animal revision currently classified demo/needs_review refuses the ordinary
--     confirmation and answers {"kind":"unpublishable"}. Only editorial_review_command (the
--     content review queue's explicit re-review, with its own evidence and editorial.review
--     audit row) can lift it, after which the ordinary publish flow works again.
--
-- The losing side of a repeated publish never reaches this function: publish_animal_publication_once
-- answers a live revision with a replay before it records an ordinary confirmation, so a
-- retry cannot rewrite the live review, its reviewed_by/reviewed_at or append another audit.
--
-- Both behaviour changes are scoped to entity_kind = 'animal'. The CMS one-step path also
-- calls this function and is outside this change.
--
-- Everything else, including the mark_unpublishable path that this function also serves
-- (classification demo/needs_review is allowed to overwrite), the revision fence, actor
-- verification, evidence shape and grants, is unchanged.
create or replace function public.record_source_review(p_actor uuid, p_command jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := p_command ->> 'entity_kind';
  v_id uuid := (p_command #>> '{entity_id}')::uuid;
  v_classification text := coalesce(p_command ->> 'classification', 'approved');
  v_source text := p_command ->> 'source';
  v_note text := nullif(pg_catalog.btrim(coalesce(p_command ->> 'note', '')), '');
  v_expected text := nullif(p_command ->> 'expected_revision', '');
  v_revision text;
  v_label text;
  v_evidence text;
  v_existing public.editorial_content_review%rowtype;
begin
  if not exists (
    select 1
    from public.admin_user a
    join auth.users u on u.id = a.auth_user_id
    where a.auth_user_id = p_actor
      and a.status = 'active'
      and a.role in ('staff', 'admin')
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= clock_timestamp())
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_kind = 'animal' then
    select d.revision::text into v_revision from public.animal_draft d where d.id = v_id for update;
  elsif v_kind = 'content' then
    select c.draft_revision_id::text into v_revision from public.content_item c where c.id = v_id for update;
  else
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  if v_revision is null then
    raise exception 'revision not found' using errcode = 'P0002';
  end if;
  if v_expected is not null and v_expected <> v_revision then
    return pg_catalog.jsonb_build_object('kind', 'conflict', 'revision', v_revision);
  end if;

  if v_classification not in ('approved', 'demo', 'needs_review') then
    raise exception 'invalid classification' using errcode = '22023';
  end if;

  v_label := case v_source
    when 'staff_on_site' then '職員現場紀錄'
    when 'medical_report' then '醫療報告'
    when 'volunteer_report' then '義工／領養家庭回報'
    when 'other' then '其他來源'
    else null
  end;
  if v_classification = 'approved' and v_label is null then
    raise exception 'invalid source' using errcode = '22023';
  end if;
  if v_source = 'other' and v_note is null then
    raise exception 'note required' using errcode = '22023';
  end if;
  if v_note is not null and pg_catalog.char_length(v_note) > 500 then
    raise exception 'note too long' using errcode = '22023';
  end if;

  v_evidence := case
    when v_label is null then coalesce(v_note, v_classification)
    when v_note is null then v_label
    else v_label || ' · ' || v_note
  end;

  -- The draft row lock above serialises this against editorial_review_command, which also
  -- locks the same draft before it writes. A prior demo/needs_review finding therefore
  -- cannot be overwritten by the ordinary publish confirmation.
  select review.*
    into v_existing
    from public.editorial_content_review as review
   where review.entity_kind = v_kind
     and review.entity_id = v_id
     and review.revision_key = v_revision;
  if found
    and v_kind = 'animal'
    and v_classification = 'approved'
    and v_existing.classification in ('demo', 'needs_review')
  then
    return pg_catalog.jsonb_build_object(
      'kind', 'unpublishable',
      'revision', v_revision,
      'classification', v_existing.classification,
      'evidence', v_existing.evidence
    );
  end if;

  insert into public.editorial_content_review(entity_kind, entity_id, revision_key, classification, evidence, reviewed_by)
  values (v_kind, v_id, v_revision, v_classification, v_evidence, p_actor)
  on conflict (entity_kind, entity_id, revision_key) do update
    set classification = excluded.classification,
        evidence = excluded.evidence,
        reviewed_by = excluded.reviewed_by,
        reviewed_at = clock_timestamp();

  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor,
    'editorial.review',
    v_kind,
    v_id::text,
    pg_catalog.jsonb_build_object(
      'revision_key', v_revision,
      'classification', v_classification,
      'source', v_source,
      'evidence', v_evidence
    )
  );

  return pg_catalog.jsonb_build_object(
    'kind', 'reviewed',
    'revision', v_revision,
    'classification', v_classification,
    'evidence', v_evidence
  );
end;
$$;

revoke all on function public.record_source_review(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_source_review(uuid, jsonb) to service_role;
