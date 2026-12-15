import { XpService } from '../xp-service';
import { deviceStorage } from '../device-storage';
import { supabase } from '@/lib/supabase';
import { MILESTONES, THRESHOLDS } from '@/lib/xp/progression';

jest.mock('../device-storage', () => {
  const values = new Map<string, unknown>();
  return { deviceStorage: {
    getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: unknown) => { values.set(key, JSON.parse(JSON.stringify(value))); }),
    removeItem: jest.fn(async (key: string) => { values.delete(key); }),
    emit: jest.fn(),
  } };
});
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
const user = '11111111-1111-4111-8111-111111111111';
const entry = '22222222-2222-4222-8222-222222222222';
const otherEntry = '33333333-3333-4333-8333-333333333333';
const snapshot = (version: number, total: number, ids: string[] = []) => ({
  user_id: user, total_xp: total, version, progression_version: 1, time_zone: 'UTC',
  acknowledged_milestone: 0, current_streak: 1, last_entry_date: null, awarded_entry_ids: ids,
  milestones: MILESTONES.map((name, index) => ({ name, threshold: THRESHOLDS[index] })),
});
beforeEach(async () => { jest.clearAllMocks(); await XpService.clear(user); });

test('updates a changed device time zone before returning refreshed progress', async () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const oldZone = zone === 'UTC' ? 'America/New_York' : 'UTC';
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: user } } } });
  (supabase.rpc as jest.Mock)
    .mockResolvedValueOnce({ data: { ...snapshot(1, 10), time_zone: oldZone }, error: null })
    .mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ data: { ...snapshot(2, 10), time_zone: zone }, error: null });
  const result = await XpService.syncDeviceTimeZone(user);
  expect(supabase.rpc).toHaveBeenNthCalledWith(2, 'set_xp_time_zone', { p_time_zone: zone, p_initialize: false });
  expect(result.snapshot?.time_zone).toBe(zone);
});

test('does not write an unchanged device time zone', async () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: user } } } });
  (supabase.rpc as jest.Mock).mockResolvedValueOnce({ data: { ...snapshot(1, 10), time_zone: zone }, error: null });
  await XpService.syncDeviceTimeZone(user);
  expect(supabase.rpc).toHaveBeenCalledTimes(1);
});

test('never changes the time zone for a different signed-in account', async () => {
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: otherEntry } } } });
  await expect(XpService.syncDeviceTimeZone(user)).rejects.toThrow('XP account mismatch');
  expect(supabase.rpc).not.toHaveBeenCalled();
});

test('does not update a streak when the device time zone cannot be detected', async () => {
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: user } } } });
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  const spy = jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...resolved, timeZone: '' });
  try {
    await expect(XpService.syncDeviceTimeZone(user)).rejects.toThrow('Unable to detect device time zone');
    expect(supabase.rpc).not.toHaveBeenCalled();
  } finally { spy.mockRestore(); }
});

test('keeps the provisional multiplier when the stored streak day is ahead of the device day', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValueOnce({ data: { ...snapshot(1, 10), current_streak: 5, last_entry_date: '9999-12-31' }, error: null });
  await XpService.refresh(user);
  await XpService.estimate(user, entry);
  expect((await XpService.cached(user)).pending[entry]).toBe(15);
});

test('reconciles confirmed awards without discarding unrelated pending entries', async () => {
  await Promise.all([XpService.estimate(user, entry), XpService.estimate(user, otherEntry)]);
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: snapshot(1, 10, [entry]), error: null });
  const cache = await XpService.refresh(user);
  expect(cache.snapshot?.total_xp).toBe(10);
  expect(cache.pending).toEqual({ [otherEntry]: 10 });
});

test('does not replace a newer snapshot when responses arrive out of order', async () => {
  let release!: (value: unknown) => void;
  (supabase.rpc as jest.Mock).mockReturnValueOnce(new Promise(resolve => { release = resolve; }))
    .mockResolvedValueOnce({ data: snapshot(2, 20), error: null });
  const slow = XpService.refresh(user);
  await new Promise(resolve => setTimeout(resolve, 0));
  await XpService.refresh(user);
  release({ data: snapshot(1, 10), error: null });
  await slow;
  expect((await XpService.cached(user)).snapshot?.total_xp).toBe(20);
});

test('clears malformed cache and ignores a refresh that completes after sign out', async () => {
  await deviceStorage.setItem(`xp_v1_${user}`, { snapshot: { version: 'invalid' } });
  expect((await XpService.cached(user)).snapshot).toBeNull();
  let release!: (value: unknown) => void;
  (supabase.rpc as jest.Mock).mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  const refresh = XpService.refresh(user);
  await new Promise(resolve => setTimeout(resolve, 0));
  await XpService.clear(user);
  release({ data: snapshot(1, 10), error: null });
  await refresh;
  expect((await XpService.cached(user)).snapshot).toBeNull();
});

test('queues an entry milestone acknowledgement offline and clears it only after confirmation', async () => {
  const rpc = supabase.rpc as jest.Mock;
  const earned = { ...snapshot(10, 100), entry_count: 10, acknowledged_entry_milestone: 1 };
  rpc.mockResolvedValueOnce({ data: earned, error: null });
  await XpService.refresh(user);

  rpc.mockResolvedValue({ data: null, error: new Error('offline') });
  await expect(XpService.acknowledgeEntry(user, 10)).resolves.toBeUndefined();
  await expect(XpService.acknowledgeEntry(user, 50)).rejects.toThrow('not been reached');
  expect((await XpService.cached(user)).pendingEntryAcknowledgement).toBe(10);
  await expect(XpService.refresh(user)).rejects.toThrow('offline');
  expect((await XpService.cached(user)).pendingEntryAcknowledgement).toBe(10);

  rpc.mockImplementation(async (name: string) => name === 'xp_progress'
    ? { data: { ...earned, version: 11, acknowledged_entry_milestone: 10 }, error: null }
    : { data: null, error: null });
  const result = await XpService.refresh(user);
  expect(rpc).toHaveBeenCalledWith('acknowledge_entry_milestone', { p_user_id: user, p_milestone: 10 });
  expect(result.snapshot?.acknowledged_entry_milestone).toBe(10);
  expect(result.pendingEntryAcknowledgement).toBeUndefined();
});

test('retains an offline XP acknowledgement until the server confirms it', async () => {
  const rpc = supabase.rpc as jest.Mock;
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: user } } } });
  rpc.mockResolvedValueOnce({ data: snapshot(10, 100), error: null });
  await XpService.refresh(user);
  rpc.mockResolvedValue({ data: null, error: new Error('offline') });
  await XpService.acknowledge(user, 1);
  expect((await XpService.cached(user)).pendingXpAcknowledgement).toBe(1);
  rpc.mockImplementation(async (name: string) => name === 'xp_progress'
    ? { data: { ...snapshot(11, 100), acknowledged_milestone: 1 }, error: null }
    : { data: null, error: null });
  const result = await XpService.refresh(user);
  expect(result.snapshot?.acknowledged_milestone).toBe(1);
  expect(result.pendingXpAcknowledgement).toBeUndefined();
});
