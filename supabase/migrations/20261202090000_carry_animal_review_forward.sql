-- A revision bump must not wash away an explicit demo/needs_review finding.
--
-- Reviews are keyed by (entity, revision). Saving the draft, restoring a published version
-- or withholding a published animal each writes a new draft revision (save/copy bump the
-- revision in animal_publication_command, unpublish_animal_with_audit bumps it too), so the
-- finding recorded for the old revision no longer matched the new one. The editor then
-- showed no marker and the next one-step publish recorded an ordinary approval: the animal
-- silently left "demo" even though nobody re-reviewed it.
--
-- Every one of those revision bumps is an UPDATE of animal_draft.revision, so one trigger
-- covers them all. It carries an explicit demo/needs_review classification forward to the
-- new revision (same classification, evidence and reviewer) and records an audit row so the
-- carry is visible. It never invents an approval: an approved revision still needs a fresh
-- review for its next revision, and a revision with no recorded review at all stays eligible
-- for the ordinary one-step publish.
create or replace function public.carry_animal_review_forward()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prior public.editorial_content_review%rowtype;
begin
  if tg_op <> 'UPDATE' or new.revision <= old.revision then
    return null;
  end if;

  select review.*
    into v_prior
    from public.editorial_content_review as review
   where review.entity_kind = 'animal'
     and review.entity_id = new.id
     and review.revision_key = old.revision::text
     and review.classification in ('demo', 'needs_review');
  if not found then
    return null;
  end if;

  -- An explicit review of the new revision already exists (for example a reviewer saved
  -- their verdict while the draft changed underneath them): that decision wins.
  if exists (
    select 1
      from public.editorial_content_review as review
     where review.entity_kind = 'animal'
       and review.entity_id = new.id
       and review.revision_key = new.revision::text
  ) then
    return null;
  end if;

  insert into public.editorial_content_review (
    entity_kind, entity_id, revision_key, classification, evidence, reviewed_by
  ) values (
    'animal', new.id, new.revision::text, v_prior.classification, v_prior.evidence,
    v_prior.reviewed_by
  );

  insert into public.audit_log (actor_user_id, action, entity, entity_id, detail)
  values (
    coalesce(new.updated_by, v_prior.reviewed_by),
    'animal.review.carry',
    'animal',
    new.id::text,
    pg_catalog.jsonb_build_object(
      'from_revision', old.revision,
      'revision', new.revision,
      'classification', v_prior.classification
    )
  );

  return null;
end;
$$;

revoke all on function public.carry_animal_review_forward() from public, anon, authenticated;
grant execute on function public.carry_animal_review_forward() to service_role;

create trigger animal_draft_review_carried
  after update of revision on public.animal_draft
  for each row execute function public.carry_animal_review_forward();
