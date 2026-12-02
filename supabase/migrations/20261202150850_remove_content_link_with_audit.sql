-- Remove only the association from the working draft. Publication uses its own revision snapshot.
create or replace function public.remove_content_link_with_audit(
  p_actor_user_id uuid, p_content_id uuid, p_expected_version integer, p_link_id uuid
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  actor public.admin_user%rowtype;
  item public.content_item%rowtype;
  removed public.content_link%rowtype;
  revision_id uuid;
begin
  actor := private.require_content_actor(p_actor_user_id);
  select * into item from public.content_item where id = p_content_id for update;
  if not found then raise exception 'Content item not found' using errcode = 'P0002'; end if;
  if item.version is distinct from p_expected_version then
    raise exception 'Stale content version' using errcode = '40001';
  end if;
  delete from public.content_link where id = p_link_id and content_item_id = p_content_id
    returning * into removed;
  if not found then raise exception 'Content link not found' using errcode = 'P0002'; end if;
  update public.content_item set version = item.version + 1, updated_by = actor.id where id = p_content_id;
  revision_id := private.insert_content_revision(p_content_id, item.version + 1, 'remove_link', actor.id);
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (p_actor_user_id, 'content.remove_link', 'content_item', p_content_id::text,
    jsonb_build_object('child_id', removed.id, 'linked_id', removed.linked_id,
      'linked_type', removed.linked_type, 'relationship', removed.relationship,
      'expected_version', p_expected_version, 'result_version', item.version + 1, 'revision_id', revision_id));
  return jsonb_build_object('content_id', p_content_id, 'version', item.version + 1,
    'child_id', removed.id, 'revision_id', revision_id);
end
$$;
revoke all on function public.remove_content_link_with_audit(uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.remove_content_link_with_audit(uuid,uuid,integer,uuid) to service_role;
