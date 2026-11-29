// Runs against a disposable PostgreSQL 17 cluster. From the repository root:
// npm install --prefix /tmp/keepsafe-pg --no-save embedded-postgres@17.12.0-beta.19
// NODE_PATH=/tmp/keepsafe-pg/node_modules node --test frontend/supabase/tests/concurrent_milestone_awards.cjs
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { createServer } = require('node:net');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const EmbeddedPostgres = require('embedded-postgres').default;

const user = '11111111-1111-4111-8111-111111111111';
const firstEntry = '22222222-2222-4222-8222-222222222222';
const secondEntry = '33333333-3333-4333-8333-333333333333';
const rolledBackEntry = '44444444-4444-4444-8444-444444444444';

async function availablePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function seed(db) {
  await db.query(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table public.profiles (id uuid primary key);
    create table public.entries (
      id uuid primary key, user_id uuid not null references public.profiles(id),
      created_at timestamptz not null default now()
    );
    create table public.user_streaks (
      user_id uuid primary key references public.profiles(id),
      current_streak integer not null default 0, max_streak integer not null default 0,
      last_entry_date date, last_access_time timestamptz
    );
  `);
  for (const filename of ['20261129034349_xp_progress.sql', '20261129082639_entry_count_milestones.sql']) {
    const sql = await readFile(join(__dirname, '../migrations', filename), 'utf8');
    await db.query(sql);
  }
  await db.query('insert into auth.users values ($1)', [user]);
  await db.query('insert into public.profiles values ($1)', [user]);
  // Keep the streak on the same local day even when a test starts around midnight UTC.
  await db.query(`
    update public.user_xp
    set time_zone = case when extract(hour from now() at time zone 'UTC') in (23, 0)
      then 'Pacific/Honolulu' else 'UTC' end
    where user_id = $1
  `, [user]);
  await db.query('insert into public.entries (id, user_id) select gen_random_uuid(), $1 from generate_series(1, 9)', [user]);
}

async function progress(db) {
  const { rows: [snapshot] } = await db.query(`
    select total_xp::int as xp, entry_count::int as entries, version::int
    from public.user_xp where user_id = $1
  `, [user]);
  return snapshot;
}

async function receipts(db) {
  const { rows } = await db.query(`
    select entry_id, awarded_xp from public.xp_awards
    where entry_id = any($1::uuid[])
    order by entry_id
  `, [[firstEntry, secondEntry, rolledBackEntry]]);
  return rows;
}

async function waitUntilBlocked(observer, waitingPid, blockingPid) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const { rows: [{ blocked }] } = await observer.query(
      'select $1::int = any(pg_blocking_pids($2::int)) as blocked', [blockingPid, waitingPid],
    );
    if (blocked) return;
  }
  assert.fail('The second entry insert never waited for the first account transaction');
}

test('concurrent entry creation crosses both thresholds atomically with one award per entry', { timeout: 30000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'keepsafe-milestones-'));
  const cluster = new EmbeddedPostgres({
    databaseDir: join(directory, 'data'),
    port: await availablePort(),
    autoRehydrateSymlinks: true,
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories='],
    onLog: () => {},
  });
  const clients = [];
  let started = false;
  let first;
  let secondWrite;
  try {
    await cluster.initialise();
    await cluster.start();
    started = true;
    for (let index = 0; index < 3; index++) {
      const client = cluster.getPgClient('postgres', '127.0.0.1');
      await client.connect();
      clients.push(client);
      await client.query("set statement_timeout = '10s'");
    }
    const [observer, writer, second] = clients;
    first = writer;
    await seed(observer);
    assert.deepEqual(await progress(observer), { xp: 90, entries: 9, version: 9 });

    const insert = 'insert into public.entries (id, user_id) values ($1, $2)';
    const { rows: [{ pid: firstPid }] } = await first.query('select pg_backend_pid() as pid');
    const { rows: [{ pid: secondPid }] } = await second.query('select pg_backend_pid() as pid');
    await first.query('begin');
    await first.query(insert, [firstEntry, user]);
    secondWrite = second.query(insert, [secondEntry, user]);
    // Observe a rejection even if it arrives before the lock assertion finishes.
    void secondWrite.catch(() => {});
    await waitUntilBlocked(observer, secondPid, firstPid);

    assert.deepEqual(await progress(first), { xp: 100, entries: 10, version: 10 });
    assert.deepEqual(await progress(observer), { xp: 90, entries: 9, version: 9 });
    assert.deepEqual(await receipts(observer), []);
    await first.query('commit');
    await secondWrite;

    const expected = { xp: 110, entries: 11, version: 11 };
    const awards = [{ entry_id: firstEntry, awarded_xp: 10 }, { entry_id: secondEntry, awarded_xp: 10 }];
    assert.deepEqual(await progress(observer), expected);
    assert.deepEqual(await receipts(observer), awards);

    await second.query(insert + ' on conflict (id) do nothing', [firstEntry, user]);
    await first.query('begin');
    await first.query(insert, [rolledBackEntry, user]);
    await first.query('rollback');
    assert.deepEqual(await progress(observer), expected);
    assert.deepEqual(await receipts(observer), awards);
  } finally {
    if (first) await first.query('rollback');
    if (secondWrite) await secondWrite.catch(() => {});
    await Promise.all(clients.map(client => client.end()));
    if (started) await cluster.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
