-- Joint requests write both preference rows in a single statement. Verify the
-- submitted set and lock both live animal records through that statement's commit.
create function private.enforce_bonded_adoption_preferences()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  application record;
  requested_ids uuid[];
  submitted_ids uuid[];
  current_animal record;
  valid_animals integer;
begin
  for application in
    select distinct d.public_application_id, d.questionnaire -> 'jointAdoption' as joint_request
    from public.adoption_application_detail d
    join inserted_preferences p on p.public_application_id = d.public_application_id
    where d.questionnaire ? 'jointAdoption'
  loop
    select array_agg(member::uuid order by member::uuid)
      into requested_ids
      from jsonb_array_elements_text(application.joint_request -> 'animalIds') as pair(member);
    select array_agg(p.animal_id order by p.animal_id)
      into submitted_ids
      from inserted_preferences p
      where p.public_application_id = application.public_application_id;
    if coalesce(cardinality(requested_ids), 0) <> 2
       or requested_ids[1] = requested_ids[2]
       or submitted_ids is distinct from requested_ids then
      raise exception 'bonded_adoption_requires_both_animals' using errcode = '23514';
    end if;

    valid_animals := 0;
    for current_animal in
      select a.id, a.name, p.animal_name_snapshot
      from public.animals a
      join inserted_preferences p on p.animal_id = a.id
      where p.public_application_id = application.public_application_id
        and a.publication_state = 'published' and a.retired_at is null
        and a.type = 'cat' and a.adoption_eligible and a.status in ('available', 'fostered')
      order by a.id
      for share of a
    loop
      if btrim(current_animal.name) = current_animal.animal_name_snapshot then
        valid_animals := valid_animals + 1;
      end if;
    end loop;
    if valid_animals <> 2 then
      raise exception 'bonded_adoption_pair_unavailable' using errcode = '23514';
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function private.enforce_bonded_adoption_preferences() from public, anon, authenticated;

create trigger enforce_bonded_adoption_preferences
  after insert on public.adoption_application_animal_preference
  referencing new table as inserted_preferences
  for each statement execute function private.enforce_bonded_adoption_preferences();
