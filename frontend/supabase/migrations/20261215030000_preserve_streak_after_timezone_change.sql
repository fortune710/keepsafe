begin;

-- Travelling west can make the current local date earlier than the last
-- recorded day. Keep the streak and its latest day until the calendar catches up.
create or replace function public.award_entry_xp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_progress public.user_xp%rowtype;
  v_streak public.user_streaks%rowtype;
  v_day date;
  v_days integer;
  v_multiplier numeric;
  v_award integer;
begin
  if not exists (select 1 from auth.users where id = new.user_id) then return new; end if;
  insert into public.user_xp(user_id) values (new.user_id) on conflict do nothing;
  select * into v_progress from public.user_xp where user_id = new.user_id for update;
  if exists (select 1 from public.xp_awards where entry_id = new.id) then return new; end if;
  insert into public.user_streaks(user_id) values (new.user_id) on conflict (user_id) do nothing;
  select * into v_streak from public.user_streaks where user_id = new.user_id for update;
  v_day := (clock_timestamp() at time zone coalesce(v_progress.time_zone, 'UTC'))::date;
  v_days := case when v_streak.last_entry_date >= v_day then greatest(v_streak.current_streak, 1)
                 when v_streak.last_entry_date = v_day - 1 then greatest(v_streak.current_streak, 0) + 1
                 else 1 end;
  v_multiplier := least(power(1.1::numeric, least(v_days - 1, 12)), 3::numeric);
  v_award := round(10 * v_multiplier);
  update public.user_streaks set current_streak = v_days, max_streak = greatest(max_streak, v_days),
    last_entry_date = greatest(v_streak.last_entry_date, v_day), last_access_time = statement_timestamp() where user_id = new.user_id;
  insert into public.xp_awards(entry_id, user_id, awarded_xp) values(new.id, new.user_id, v_award);
  update public.user_xp set total_xp = total_xp + v_award, entry_count = entry_count + 1, version = version + 1, updated_at = now()
    where user_id = new.user_id;
  return new;
end $$;
revoke all on function public.award_entry_xp() from public, anon, authenticated;

commit;
