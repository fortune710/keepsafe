import { deviceStorage } from '../device-storage';

const userId = 'calendar-merge-test-user';
afterEach(async () => { await deviceStorage.removeItem(`entries_${userId}`); });

test('merges a capture saved while a server snapshot is being persisted', async () => {
  const pending = { id: 'pending', user_id: userId, status: 'pending', created_at: '2026-03-07T12:00:00Z' };
  const remote = { id: 'remote', user_id: userId, created_at: '2026-03-06T12:00:00Z' };
  await Promise.all([
    deviceStorage.addEntry(userId, pending),
    deviceStorage.setEntries(userId, [remote]),
  ]);
  expect((await deviceStorage.getEntries(userId))?.map((entry) => entry.id)).toEqual(expect.arrayContaining(['pending', 'remote']));
});
