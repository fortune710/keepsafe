-- Run on a migrated local database with a profile and diary; all changes roll back.
begin;
do $$
declare
  v_user uuid; v_diary uuid; v_first uuid := gen_random_uuid(); v_second uuid := gen_random_uuid();
  v_xp bigint; v_award integer; v_data jsonb;
begin
  select d.user_id, d.id into v_user, v_diary from public.diaries d limit 1;
  if v_user is null then raise exception 'Seed a local user and diary before running this test'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  insert into public.user_xp(user_id) values(v_user) on conflict do nothing;
  update public.user_xp set total_xp = 0, time_zone = 'UTC', acknowledged_milestone = 0 where user_id = v_user;
  insert into public.user_streaks(user_id, current_streak, max_streak, last_entry_date)
    values(v_user, 2, 2, (statement_timestamp() at time zone 'UTC')::date - 1)
    on conflict(user_id) do update set current_streak = 2, max_streak = 2, last_entry_date = excluded.last_entry_date;
  insert into public.entries(id, user_id, diary_id, type, attachments)
    values(v_first, v_user, v_diary, 'photo', '[]'::jsonb);
  select total_xp into v_xp from public.user_xp where user_id = v_user;
  select awarded_xp into v_award from public.xp_awards where entry_id = v_first;
  if v_xp <> 12 or v_award <> 12 then raise exception 'Unexpected first award: %, %', v_xp, v_award; end if;
  insert into public.entries(id, user_id, diary_id, type, attachments)
    values(v_second, v_user, v_diary, 'photo', '[]'::jsonb);
  if (select current_streak from public.user_streaks where user_id = v_user) <> 3 then raise exception 'Same-day entry changed streak'; end if;
  if (select total_xp from public.user_xp where user_id = v_user) <> 24 then raise exception 'Second entry not awarded'; end if;
  update public.entries set text_content = 'edited' where id = v_second;
  delete from public.entries where id = v_first;
  if (select total_xp from public.user_xp where user_id = v_user) <> 24 or not exists (select 1 from public.xp_awards where entry_id = v_first) then
    raise exception 'Editing or deleting changed the award';
  end if;
  v_data := public.xp_progress(array[v_first, v_second]);
  if jsonb_array_length(v_data->'awarded_entry_ids') <> 2 or jsonb_array_length(v_data->'milestones') <> 10 then
    raise exception 'Progress reconciliation returned invalid data';
  end if;
  begin
    perform public.acknowledge_xp_milestone(1);
    raise exception 'Expected an unearned milestone to be rejected';
  exception when raise_exception then
    if sqlerrm <> 'Invalid milestone' then raise; end if;
  end;
end $$;
rollback;
