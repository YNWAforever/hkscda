begin;

do $$
declare
  actor uuid := gen_random_uuid();
  other_actor uuid := gen_random_uuid();
  cat uuid := 'fffdec17-0000-4000-8000-000000000001';
  dog uuid := 'fffdec17-0000-4000-8000-000000000002';
  batch_id uuid := gen_random_uuid();
  changed_batch uuid := gen_random_uuid();
  crop jsonb := '{"mode":"crop","sourceWidth":900,"sourceHeight":1200,"left":150,"top":125,"side":600}';
  fit jsonb := '{"mode":"fit"}';
  items jsonb;
  cat_url text := 'https://fixture.invalid/cat-main.jpg';
  dog_url text := 'https://fixture.invalid/dog-main.jpg';
begin
  insert into auth.users(id,email) values (actor, actor || '@fixture.invalid'), (other_actor, other_actor || '@fixture.invalid');
  insert into public.admin_user(auth_user_id,email,role,status) values
    (actor, actor || '@fixture.invalid', 'staff','active'),
    (other_actor, other_actor || '@fixture.invalid', 'treasurer','active');
  insert into public.animals(id,type,name,gender,age,status,publication_state,adoption_eligible,image_url)
  values (cat,'cat','Fixture framing cat','female','約 2 歲','available','published',true,cat_url),
    (dog,'dog','Fixture framing dog','male','約 2 歲','available','published',true,dog_url);

  items := jsonb_build_array(
    jsonb_build_object('animalId',cat,'source',cat_url,'framing',crop,'expectedBatchId',null),
    jsonb_build_object('animalId',dog,'source',dog_url,'framing',fit,'expectedBatchId',null));
  begin
    perform public.approve_animal_card_framing_with_audit(other_actor,batch_id,items);
    raise exception 'Treasurer was allowed to approve';
  exception when insufficient_privilege then null;
  end;
  perform public.approve_animal_card_framing_with_audit(actor,batch_id,items);
  perform public.approve_animal_card_framing_with_audit(actor,batch_id,items);
  if (select image_card_framing from public.animals where id=cat) is distinct from crop
    or (select image_card_framing from public.animals where id=dog) is distinct from fit
    or (select image_url from public.animals where id=cat) is distinct from cat_url then
    raise exception 'Approval failed to preserve original photos or framing';
  end if;

  perform public.undo_animal_card_framing_with_audit(actor,batch_id);
  perform public.undo_animal_card_framing_with_audit(actor,batch_id);
  if exists (select from public.animals where id in (cat,dog) and image_card_framing is not null) then
    raise exception 'Undo did not restore original framing';
  end if;
  if (select count(*) from public.audit_log where entity_id=batch_id::text
    and action in ('animal.card_framing.approve','animal.card_framing.undo')) <> 2 then
    raise exception 'Retry duplicated an audit entry';
  end if;

  update public.animals set image_focal_x=25 where id=dog;
  begin
    perform public.approve_animal_card_framing_with_audit(actor,changed_batch,items);
    raise exception 'Protected manual crop was overwritten';
  exception when serialization_failure then null;
  end;
  if exists (select from public.animals where id=cat and image_card_framing is not null)
    or exists (select from public.animal_photo_framing_batches where id=changed_batch) then
    raise exception 'Stale item left a partial approval';
  end if;

  update public.animals set image_focal_x=50 where id=dog;
  perform public.approve_animal_card_framing_with_audit(actor,changed_batch,items);
  update public.animals set image_url='https://fixture.invalid/new-dog.jpg' where id=dog;
  begin
    perform public.undo_animal_card_framing_with_audit(actor,changed_batch);
    raise exception 'Undo accepted a replaced source';
  exception when serialization_failure then null;
  end;
  if (select image_card_framing from public.animals where id=cat) is distinct from crop
    or (select image_card_framing from public.animals where id=dog) is not null then
    raise exception 'Manual edit or rollback did not preserve the expected photo state';
  end if;
  if has_function_privilege('anon','public.approve_animal_card_framing_with_audit(uuid,uuid,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.undo_animal_card_framing_with_audit(uuid,uuid)','EXECUTE')
    or has_column_privilege('anon','public.animals','image_card_framing_batch_id','SELECT') then
    raise exception 'Photo write or private batch permission leaked';
  end if;
  set local role anon;
  if (public.public_animal_listing_page_with_framing(
    '{"purpose":"adoption","species":"cat","query":"Fixture framing cat"}')->'items'->0->'image_card_framing')
    is distinct from crop then
    raise exception 'Approved framing is missing from the anonymous listing';
  end if;
  reset role;
end $$;

rollback;
