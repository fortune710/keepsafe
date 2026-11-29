-- Versioned progression definition is the source of truth for clients and acknowledgement.
create table public.xp_milestones (
  progression_version integer not null,
  milestone integer not null check (milestone between 0 and 9),
  name text not null,
  threshold bigint not null check (threshold >= 0),
  primary key (progression_version, milestone)
);
alter table public.xp_milestones enable row level security;
revoke all on public.xp_milestones from public, anon, authenticated;
grant select on public.xp_milestones to authenticated;
create policy "Read milestones" on public.xp_milestones for select to authenticated using (true);
do $$
declare names text[] := array['Beginning','Wanderer','Explorer','Pathfinder','Voyager','Trailblazer','Navigator','Pioneer','Wayfinder','Horizon'];
  v_total bigint := 0; v_step bigint := 100; i integer;
begin
  for i in 0..9 loop
    insert into public.xp_milestones values (1, i, names[i + 1], v_total);
    v_total := v_total + v_step; v_step := ceil(v_step * 1.5);
  end loop;
end $$;
-- XP is awarded in the same transaction as the entry, never by the client.
create table public.user_xp (
  user_id uuid primary key references auth.users(id) on delete cascade,
  total_xp bigint not null default 0 check (total_xp >= 0),
  time_zone text,
  progression_version integer not null default 1,
  version bigint not null default 0,
  acknowledged_milestone integer not null default 0 check (acknowledged_milestone between 0 and 9),
  updated_at timestamptz not null default now()
);
create table public.xp_awards (
  entry_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  awarded_xp smallint not null check (awarded_xp > 0),
  awarded_at timestamptz not null default now()
);
create index xp_awards_user_id_idx on public.xp_awards(user_id);
alter table public.user_xp enable row level security;
alter table public.xp_awards enable row level security;
revoke all on public.user_xp, public.xp_awards from public, anon, authenticated;
grant select on public.user_xp, public.xp_awards to authenticated;
create policy "Read own XP" on public.user_xp for select to authenticated using ((select auth.uid()) = user_id);
create policy "Read own XP awards" on public.xp_awards for select to authenticated using ((select auth.uid()) = user_id);
-- Some legacy profiles do not have an Auth account and cannot own XP.
insert into public.user_xp(user_id)
  select p.id from public.profiles p join auth.users u on u.id = p.id
  on conflict do nothing;
create or replace function public.initialize_user_xp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = new.id) then return new; end if;
  insert into public.user_xp(user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
revoke all on function public.initialize_user_xp() from public, anon, authenticated;
create trigger initialize_user_xp after insert on public.profiles for each row execute function public.initialize_user_xp();

-- Old clients may continue to attempt these writes; they cannot overwrite server streaks.
drop policy if exists "Users can insert own streak" on public.user_streaks;
drop policy if exists "Users can update own streak" on public.user_streaks;
drop policy if exists "Users can delete own streak" on public.user_streaks;
revoke insert, update, delete on public.user_streaks from authenticated;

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
  update public.user_xp set total_xp = total_xp + v_award, version = version + 1, updated_at = now()
    where user_id = new.user_id;
  return new;
end $$;
revoke all on function public.award_entry_xp() from public, anon, authenticated;
create trigger award_entry_xp after insert on public.entries for each row execute function public.award_entry_xp();

create or replace function public.xp_progress(p_pending_ids uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_result jsonb;
begin
  if v_user is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  insert into public.user_xp(user_id) values(v_user) on conflict do nothing;
  select jsonb_build_object('user_id', x.user_id, 'total_xp', x.total_xp, 'version', x.version,
    'progression_version', x.progression_version, 'time_zone', x.time_zone,
    'acknowledged_milestone', x.acknowledged_milestone,
    'current_streak', case when s.last_entry_date >= (statement_timestamp() at time zone coalesce(x.time_zone, 'UTC'))::date - 1 then s.current_streak else 0 end,
    'last_entry_date', s.last_entry_date,
    'milestones', (select jsonb_agg(jsonb_build_object('name', m.name, 'threshold', m.threshold) order by m.milestone) from public.xp_milestones m where m.progression_version = x.progression_version),
    'awarded_entry_ids', coalesce((select jsonb_agg(a.entry_id) from public.xp_awards a where a.user_id = v_user and a.entry_id = any(p_pending_ids)), '[]'::jsonb))
    into v_result from public.user_xp x left join public.user_streaks s on s.user_id = x.user_id where x.user_id = v_user;
  return v_result;
end $$;
create or replace function public.set_xp_time_zone(p_time_zone text, p_initialize boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then raise exception 'Invalid time zone'; end if;
  insert into public.user_xp(user_id) values(v_user) on conflict do nothing;
  update public.user_xp set time_zone = p_time_zone, version = version + 1, updated_at = now()
    where user_id = v_user and (not p_initialize or time_zone is null);
end $$;
create or replace function public.acknowledge_xp_milestone(p_milestone integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_total bigint; v_version integer; v_level integer;
begin
  if v_user is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  select total_xp, progression_version into v_total, v_version from public.user_xp where user_id = v_user for update;
  select coalesce(max(milestone), 0) into v_level from public.xp_milestones where progression_version = v_version and threshold <= v_total;
  if p_milestone < 0 or p_milestone > v_level then raise exception 'Invalid milestone'; end if;
  update public.user_xp set acknowledged_milestone = greatest(acknowledged_milestone, p_milestone), version = version + 1, updated_at = now() where user_id = v_user;
end $$;
revoke all on function public.xp_progress(uuid[]), public.set_xp_time_zone(text, boolean), public.acknowledge_xp_milestone(integer) from public, anon;
grant execute on function public.xp_progress(uuid[]), public.set_xp_time_zone(text, boolean), public.acknowledge_xp_milestone(integer) to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') and not exists
    (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'user_xp') then
    alter publication supabase_realtime add table public.user_xp;
  end if;
end $$;
