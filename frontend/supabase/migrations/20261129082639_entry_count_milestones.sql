begin;

-- Serialize the baseline with entry creation. The same receipt protects XP and
-- the lifetime count against retries, even after the entry itself is deleted.
lock table public.entries in share row exclusive mode;
alter table public.user_xp
  add column entry_count bigint not null default 0 check (entry_count >= 0),
  add column acknowledged_entry_milestone smallint not null default 0
    check (acknowledged_entry_milestone in (0, 1, 10, 50, 100, 250, 500, 1000)
      and acknowledged_entry_milestone <= entry_count);
alter table public.xp_awards drop constraint xp_awards_awarded_xp_check;
alter table public.xp_awards add constraint xp_awards_awarded_xp_check check (awarded_xp >= 0);

-- Seed receipts for pre-XP entries without granting historical XP. Existing
-- award receipts also cover entries saved and later deleted after XP launched.
insert into public.xp_awards (entry_id, user_id, awarded_xp, awarded_at)
select e.id, e.user_id, 0, coalesce(e.created_at, statement_timestamp())
from public.entries e
join auth.users u on u.id = e.user_id
where not exists (select 1 from public.xp_awards a where a.entry_id = e.id)
on conflict (entry_id) do nothing;

-- Existing accounts continue from their historical total. Only new threshold
-- crossings interrupt the user with a celebration after deployment.
insert into public.user_xp (user_id, entry_count, acknowledged_entry_milestone, version)
select totals.user_id, totals.entry_count,
  (select coalesce(max(milestone), 0) from unnest(array[1, 10, 50, 100, 250, 500, 1000]) milestone
   where milestone <= totals.entry_count),
  1
from (select user_id, count(*) as entry_count from public.xp_awards group by user_id) totals
on conflict (user_id) do update set
  entry_count = excluded.entry_count,
  acknowledged_entry_milestone = excluded.acknowledged_entry_milestone,
  version = user_xp.version + 1,
  updated_at = now();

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
  v_day := (statement_timestamp() at time zone coalesce(v_progress.time_zone, 'UTC'))::date;
  v_days := case when v_streak.last_entry_date = v_day then greatest(v_streak.current_streak, 1)
                 when v_streak.last_entry_date = v_day - 1 then greatest(v_streak.current_streak, 0) + 1
                 else 1 end;
  v_multiplier := least(power(1.1::numeric, least(v_days - 1, 12)), 3::numeric);
  v_award := round(10 * v_multiplier);
  update public.user_streaks set current_streak = v_days, max_streak = greatest(max_streak, v_days),
    last_entry_date = v_day, last_access_time = statement_timestamp() where user_id = new.user_id;
  insert into public.xp_awards(entry_id, user_id, awarded_xp)
    values(new.id, new.user_id, v_award);
  update public.user_xp set total_xp = total_xp + v_award, entry_count = entry_count + 1, version = version + 1, updated_at = now()
    where user_id = new.user_id;
  return new;
end $$;
revoke all on function public.award_entry_xp() from public, anon, authenticated;

create or replace function public.xp_progress(p_pending_ids uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_result jsonb;
begin
  if v_user is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  insert into public.user_xp(user_id) values(v_user) on conflict do nothing;
  select jsonb_build_object('user_id', x.user_id, 'total_xp', x.total_xp, 'version', x.version,
    'progression_version', x.progression_version, 'time_zone', x.time_zone,
    'acknowledged_milestone', x.acknowledged_milestone,
    'entry_count', x.entry_count, 'acknowledged_entry_milestone', x.acknowledged_entry_milestone,
    'current_streak', case when s.last_entry_date >= (statement_timestamp() at time zone coalesce(x.time_zone, 'UTC'))::date - 1 then s.current_streak else 0 end,
    'last_entry_date', s.last_entry_date,
    'milestones', (select jsonb_agg(jsonb_build_object('name', m.name, 'threshold', m.threshold) order by m.milestone) from public.xp_milestones m where m.progression_version = x.progression_version),
    'awarded_entry_ids', coalesce((select jsonb_agg(a.entry_id) from public.xp_awards a where a.user_id = v_user and a.entry_id = any(p_pending_ids)), '[]'::jsonb))
    into v_result from public.user_xp x left join public.user_streaks s on s.user_id = x.user_id where x.user_id = v_user;
  return v_result;
end $$;

-- The explicit account ID keeps a queued acknowledgement bound to its owner,
-- even if the signed-in account changes while the device is reconnecting.
create function public.acknowledge_entry_milestone(p_user_id uuid, p_milestone integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_count bigint;
begin
  if auth.uid() is null or p_user_id is distinct from auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select entry_count into v_count from public.user_xp where user_id = p_user_id for update;
  if p_milestone is null or p_milestone not in (1, 10, 50, 100, 250, 500, 1000)
    or v_count is null or p_milestone > v_count then
    raise exception 'Invalid entry milestone' using errcode = '22023';
  end if;
  update public.user_xp
  set acknowledged_entry_milestone = p_milestone, version = version + 1, updated_at = now()
  where user_id = p_user_id and acknowledged_entry_milestone < p_milestone;
end $$;
revoke all on function public.acknowledge_entry_milestone(uuid, integer) from public, anon, authenticated;
grant execute on function public.acknowledge_entry_milestone(uuid, integer) to authenticated;

commit;
