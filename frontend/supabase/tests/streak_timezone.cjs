// Run with NODE_PATH pointing to @electric-sql/pglite (see production-config-check.yml).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

async function main() {
  const db = new PGlite();
  const user = '11111111-1111-4111-8111-111111111111';
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table auth.users (id uuid primary key);
      create table public.profiles (id uuid primary key);
      create table public.entries (id uuid primary key, user_id uuid not null, created_at timestamptz default now());
      create table public.user_streaks (user_id uuid primary key, current_streak integer not null default 0, max_streak integer not null default 0, last_entry_date date, last_access_time timestamptz);
    `);
    for (const migration of ['20261129034349_xp_progress.sql', '20261129082639_entry_count_milestones.sql', '20261215030000_preserve_streak_after_timezone_change.sql']) {
      await db.exec(fs.readFileSync(path.join(__dirname, '../migrations', migration), 'utf8'));
    }
    await db.query('insert into auth.users values ($1)', [user]);
    await db.query('insert into public.profiles values ($1)', [user]);
    await db.query("update public.user_xp set time_zone = 'UTC' where user_id = $1", [user]);
    const entry = async (lastDayOffset, streak) => {
      await db.query(`insert into public.user_streaks (user_id, current_streak, max_streak, last_entry_date)
        values ($1, $2, $2, (clock_timestamp() at time zone 'UTC')::date + $3::integer)
        on conflict (user_id) do update set current_streak = $2, max_streak = $2, last_entry_date = (clock_timestamp() at time zone 'UTC')::date + $3::integer`, [user, streak, lastDayOffset]);
      const result = await db.query('insert into public.entries (id, user_id) values (gen_random_uuid(), $1) returning id', [user]);
      const { rows: [row] } = await db.query(`select s.current_streak, s.last_entry_date::text, a.awarded_xp,
        ((clock_timestamp() at time zone 'UTC')::date + $3::integer)::text as prior_day
        from public.user_streaks s join public.xp_awards a on a.user_id = s.user_id
        where s.user_id = $1 and a.entry_id = $2`, [user, result.rows[0].id, lastDayOffset]);
      return row;
    };
    const backward = await entry(1, 5);
    assert.equal(backward.current_streak, 5);
    assert.equal(backward.last_entry_date, backward.prior_day);
    assert.equal(backward.awarded_xp, 15);
    assert.equal((await entry(0, 5)).current_streak, 5);
    assert.equal((await entry(-1, 5)).current_streak, 6);
    assert.equal((await entry(-2, 5)).current_streak, 1);
    console.log('Streak time-zone migration tests passed.');
  } finally { await db.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
