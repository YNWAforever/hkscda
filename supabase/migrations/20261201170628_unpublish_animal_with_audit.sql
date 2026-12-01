-- Withholding an animal must not publish the working draft or change its care status.
create function public.unpublish_animal_with_audit(p_actor uuid, p_animal_id uuid, p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_revision bigint;
  v_state text;
begin
  if not exists (select 1 from public.admin_user a join auth.users u on u.id = a.auth_user_id
    where a.auth_user_id = p_actor and a.status = 'active' and a.role in ('admin','staff')
    and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until <= clock_timestamp())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select revision into v_revision from public.animal_draft where id = p_animal_id for update;
  select publication_state into v_state from public.animals where id = p_animal_id for update;
  if not found then return jsonb_build_object('kind','not_found'); end if;
  if coalesce(v_revision,0) is distinct from p_expected_revision then
    return jsonb_build_object('kind','conflict');
  end if;
  if v_state = 'published' then
    update public.animals set publication_state = 'unpublished', updated_at = clock_timestamp() where id = p_animal_id;
    update public.animal_draft set body = jsonb_set(body,'{publication_state}','"unpublished"'),
      revision = revision + 1, updated_at = clock_timestamp(), updated_by = p_actor
      where id = p_animal_id returning revision into v_revision;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (p_actor,'animal.unpublish','animal',p_animal_id::text,jsonb_build_object('revision',coalesce(v_revision,0)));
    v_state := 'unpublished';
  end if;
  return jsonb_build_object('kind','visibility','publication_state',v_state,'revision',coalesce(v_revision,0));
end $$;
revoke all on function public.unpublish_animal_with_audit(uuid,uuid,bigint) from public, anon, authenticated;
grant execute on function public.unpublish_animal_with_audit(uuid,uuid,bigint) to service_role;
