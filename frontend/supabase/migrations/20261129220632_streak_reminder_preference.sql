alter table public.notification_settings
  add column if not exists streak_reminders boolean not null default true;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'notification_settings') then
    alter publication supabase_realtime add table public.notification_settings;
  end if;
end $$;
