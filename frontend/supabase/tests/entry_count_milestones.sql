-- Exercise the account counter independently of XP and diary selection.
begin;
do $$
declare
  v_user uuid;
  v_first_diary uuid;
  v_second_diary uuid;
  v_first_entry uuid := gen_random_uuid();
  v_entry uuid;
  v_snapshot jsonb;
  v_index integer;
begin
  select d.user_id, d.id into v_user, v_first_diary
  from public.diaries d join auth.users u on u.id = d.user_id limit 1;
  if v_user is null then raise exception 'Seed a local user and diary before running this test'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  insert into public.user_xp(user_id) values(v_user) on conflict do nothing;
  update public.user_xp set entry_count = 0, acknowledged_entry_milestone = 0 where user_id = v_user;
  insert into public.diaries(user_id, name) values(v_user, 'Secondary test diary') returning id into v_second_diary;

  begin
    perform public.acknowledge_entry_milestone(v_user, 1);
    raise exception 'Unearned entry milestone was accepted';
  exception when invalid_parameter_value then
    null;
  end;

  for v_index in 1..1000 loop
    v_entry := case when v_index = 1 then v_first_entry else gen_random_uuid() end;
    insert into public.entries(id, user_id, diary_id, type, attachments)
      values(v_entry, v_user, case when v_index % 2 = 0 then v_second_diary else v_first_diary end, 'photo', '[]'::jsonb);
    if v_index in (1, 10, 50, 100, 250, 500, 1000) then
      v_snapshot := public.xp_progress();
      if (v_snapshot->>'entry_count')::bigint is distinct from v_index::bigint then
        raise exception 'Incorrect entry count at %: %', v_index, v_snapshot;
      end if;
      perform public.acknowledge_entry_milestone(v_user, v_index);
      v_snapshot := public.xp_progress();
      if (v_snapshot->>'acknowledged_entry_milestone')::integer is distinct from v_index then
        raise exception 'Acknowledgement did not advance at %', v_index;
      end if;
    end if;
  end loop;

  update public.entries set text_content = 'edited' where id = v_first_entry;
  delete from public.entries where id = v_first_entry;
  insert into public.entries(id, user_id, diary_id, type, attachments)
    values(v_first_entry, v_user, v_first_diary, 'photo', '[]'::jsonb);
  perform public.acknowledge_entry_milestone(v_user, 10);
  if not exists (select 1 from public.user_xp where user_id = v_user and entry_count = 1000 and acknowledged_entry_milestone = 1000) then
    raise exception 'An edit, deletion, retry, or stale acknowledgement changed progress';
  end if;

  begin
    perform public.acknowledge_entry_milestone(gen_random_uuid(), 1);
    raise exception 'Another account could be acknowledged';
  exception when insufficient_privilege then
    null;
  end;
end $$;
rollback;
