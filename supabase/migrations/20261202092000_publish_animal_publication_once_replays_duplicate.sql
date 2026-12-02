-- A second publish of the same draft revision is a replay, not another publication, and the
-- ordinary source confirmation is recorded in the same transaction as the publish.
--
-- animal_publication_publish_receipt (20260926180000) already replays a retried request that
-- still carries the same preview_id (a lost HTTP response). But the animal editor creates a
-- fresh preview on every publish attempt, so pressing publish again -- or two staff members
-- publishing the same unchanged revision from separate previews -- inserted a second
-- animal_publication_version row and a second animal.publish audit row for identical content.
--
-- The route used to call record_source_review in a separate RPC before creating the preview
-- and publishing. That left a window where two staff members could interleave their review
-- confirmations: the stored approval evidence could end up being one request's while the
-- immutable version reason was the other's, and a failed publish could still leave a review
-- behind. This function now takes the verified-actor gate, the animal_draft row lock (the
-- same lock animal_publication_command takes), the real draft revision check, the preview
-- validity check and the ordinary publish confirmation into one transaction:
--
--   * a revision that is already the live publication is answered with a replay before
--     anything is written; only this real live replay ignores the retry's new source/note.
--     A fresh ordinary confirmation of that same live revision still walks the current
--     classification gate first, so a demo/needs_review flag added after publication answers
--     unpublishable instead of a false success; an exact committed-preview retry above still
--     recovers the receipt before the gate;
--   * otherwise the preview is checked first (owned by this actor, unexpired, at the locked
--     draft revision), so an expired/foreign/stale preview conflicts without writing a
--     review, a version or an audit row;
--   * an explicit demo/needs_review finding refuses the publish (record_source_review answers
--     unpublishable) without writing anything;
--   * the ordinary confirmation records the source/note the staff member actually submitted,
--     even when the revision had a pre-existing approved review, and the immutable version
--     reason is that same stored evidence (audit #3);
--   * a repeat publish of the draft revision that is currently live answers
--     {"kind":"published","version_id":<live version>,"replayed":true}; the route then retries
--     that version's queued media copies, and no review/audit row is rewritten;
--   * a retried request whose preview_id already committed replays its receipt even if the
--     draft was saved since (the publish did commit; only the response was lost).
--
-- Only the actual locked draft revision is used for replay; a caller-supplied
-- expected_revision that no longer matches the draft is a conflict, never a replay. Historical
-- duplicate versions from before this fix are left untouched -- this function never rewrites
-- or deletes animal_publication_version rows. mark_unpublishable remains a separate review
-- command on the route.
create or replace function public.publish_animal_publication_once(
  p_actor uuid,
  p_command jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_version_id uuid;
  v_animal_id uuid;
  v_expected bigint;
  v_revision bigint;
  v_state text;
  v_live_version_id uuid;
  v_live_revision bigint;
  v_review jsonb;
  v_classification text;
  v_classification_evidence text;
  v_reason text;
begin
  if p_actor is null or p_command->>'kind' is distinct from 'publish' then
    raise exception 'invalid animal publication command' using errcode = '22023';
  end if;
  -- Same verified, unbanned staff/admin gate as animal_publication_command. The replay and
  -- review branches below must not be reachable by an unverified actor.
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
  if nullif(p_command->>'animal_id', '') is null then
    raise exception 'invalid animal publication command' using errcode = '22023';
  end if;
  v_animal_id := (p_command->>'animal_id')::uuid;
  if nullif(p_command->>'expected_revision', '') is not null then
    if p_command->>'expected_revision' !~ '^[0-9]+$' then
      raise exception 'invalid animal publication command' using errcode = '22023';
    end if;
    v_expected := (p_command->>'expected_revision')::bigint;
  end if;

  -- Lost response: this exact preview already committed a version. The draft may have been
  -- saved since; the committed publish is still what the caller must be told about.
  select receipt.version_id into v_version_id
  from public.animal_publication_publish_receipt as receipt
  where receipt.preview_id = (p_command->>'preview_id')::uuid
    and receipt.animal_id = v_animal_id
    and receipt.actor_id = p_actor;
  if found then
    return pg_catalog.jsonb_build_object(
      'kind', 'published',
      'version_id', v_version_id,
      'replayed', true
    );
  end if;

  -- This is the only draft read the decision uses: the actual current revision under the same
  -- row lock animal_publication_command takes, so concurrent saves/publishes are serialised.
  select draft.revision into v_revision
  from public.animal_draft as draft
  where draft.id = v_animal_id
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('kind', 'not_found');
  end if;
  if v_expected is not null and v_revision <> v_expected then
    return pg_catalog.jsonb_build_object('kind', 'conflict');
  end if;

  -- A fresh ordinary confirmation (publish_with_review) checks the current classification
  -- before the live replay: staff can mark the live revision demo/needs_review after it was
  -- published, and confirming it again must answer unpublishable, not a false replay success.
  -- Nothing is written on this path; the exact committed-preview retry above still recovers.
  if nullif(p_command->>'source', '') is not null then
    select review.classification, review.evidence
      into v_classification, v_classification_evidence
      from public.editorial_content_review as review
     where review.entity_kind = 'animal'
       and review.entity_id = v_animal_id
       and review.revision_key = v_revision::text;
    if found and v_classification in ('demo', 'needs_review') then
      return pg_catalog.jsonb_build_object(
        'kind', 'unpublishable',
        'revision', v_revision,
        'classification', v_classification,
        'evidence', v_classification_evidence
      );
    end if;
  end if;

  -- A repeat publish of the draft revision that is currently live is a real replay: it answers
  -- before any review write, so the retry's new source/note cannot rewrite the live review or
  -- append an audit row. The preview of a losing separate publish may already have been
  -- consumed by the winner, which is why this check comes before the preview check.
  select animal.publication_state, live.id, live.revision
    into v_state, v_live_version_id, v_live_revision
    from public.animals as animal
    join lateral (
      select version.id, version.revision
        from public.animal_publication_version as version
       where version.animal_id = animal.id
       order by version.created_at desc, version.id desc
       limit 1
    ) as live on true
   where animal.id = v_animal_id;
  if found and v_state = 'published' and v_live_revision = v_revision then
    delete from public.animal_publication_preview
     where id = (p_command->>'preview_id')::uuid
       and animal_id = v_animal_id
       and created_by = p_actor;
    return pg_catalog.jsonb_build_object(
      'kind', 'published',
      'version_id', v_live_version_id,
      'replayed', true
    );
  end if;

  -- First publication of this revision: the preview must be this actor's, unexpired and at the
  -- locked revision before any review is recorded. A stale preview conflicts without leaving a
  -- review/version/audit behind.
  if not exists (
    select 1
    from public.animal_publication_preview as preview
    where preview.id = (p_command->>'preview_id')::uuid
      and preview.animal_id = v_animal_id
      and preview.created_by = p_actor
      and preview.draft_revision = v_revision
      and preview.expires_at > clock_timestamp()
  ) then
    return pg_catalog.jsonb_build_object('kind', 'conflict');
  end if;

  -- Ordinary one-step publish (publish_with_review carries source/note): record the source
  -- confirmation inside this transaction, in the draft-lock order. record_source_review keeps
  -- its evidence shape and audit, refuses to lift demo/needs_review, and stores the submitted
  -- source/note even when the revision already had an approved review. mark_unpublishable is
  -- still a separate review command.
  v_reason := nullif(pg_catalog.btrim(coalesce(p_command->>'reason', '')), '');
  if nullif(p_command->>'source', '') is not null then
    v_review := public.record_source_review(
      p_actor,
      pg_catalog.jsonb_build_object(
        'entity_kind', 'animal',
        'entity_id', v_animal_id,
        'expected_revision', v_revision::text,
        'classification', 'approved',
        'source', p_command->>'source',
        'note', coalesce(p_command->>'note', '')
      )
    );
    if v_review->>'kind' = 'unpublishable' then
      return v_review;
    end if;
    if v_review->>'kind' is distinct from 'reviewed'
      or v_review->>'revision' is distinct from v_revision::text
    then
      return pg_catalog.jsonb_build_object('kind', 'conflict');
    end if;
    -- The version row is immutable; its reason must be the approval evidence stored next to
    -- it, which is the source/note this staff member submitted.
    v_reason := v_review->>'evidence';
  end if;

  if v_reason is not null then
    p_command := pg_catalog.jsonb_set(p_command, '{reason}', pg_catalog.to_jsonb(v_reason));
  end if;

  -- The existing command re-checks the actor, locks the draft again (already ours), enforces
  -- preview ownership/revision/expiry and inserts the version and audit fact in this txn.
  v_result := public.animal_publication_command(p_actor, p_command);
  if v_result->>'kind' = 'published' then
    insert into public.animal_publication_publish_receipt (
      preview_id, animal_id, actor_id, version_id
    ) values (
      (p_command->>'preview_id')::uuid,
      v_animal_id,
      p_actor,
      (v_result->>'version_id')::uuid
    );
  end if;
  return v_result;
end;
$$;

revoke all on function public.publish_animal_publication_once(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.publish_animal_publication_once(uuid, jsonb)
  to service_role;
