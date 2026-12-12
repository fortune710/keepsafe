import { EntryService } from '../entry-service';
import { deviceStorage } from '../device-storage';
import { supabase } from '@/lib/supabase';

const mockPage = jest.fn();
const mockQuery = {
  select: jest.fn(), eq: jest.fn(), order: jest.fn(), limit: jest.fn(), or: jest.fn(),
  then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => mockPage().then(resolve, reject),
};
jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn(() => mockQuery) } }));
jest.mock('../device-storage', () => ({ deviceStorage: { getEntries: jest.fn(), setEntries: jest.fn() } }));

const userId = 'ed0bd85c-faa5-4388-a255-f9cbb875321f';
beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.select.mockReturnValue(mockQuery);
  mockQuery.eq.mockReturnValue(mockQuery);
  mockQuery.order.mockReturnValue(mockQuery);
  mockQuery.limit.mockReturnValue(mockQuery);
  mockQuery.or.mockReturnValue(mockQuery);
  (deviceStorage.setEntries as jest.Mock).mockResolvedValue(undefined);
});

test('uses a stable timestamp and id cursor to fetch every page and persists it', async () => {
  const firstPage = Array.from({ length: 500 }, (_, index) => ({ id: `entry-${index}`, user_id: userId, created_at: '2026-03-06T12:00:00Z' }));
  const older = { id: 'older-entry', user_id: userId, created_at: '2026-02-25T12:00:00Z' };
  mockPage.mockResolvedValueOnce({ data: firstPage, error: null }).mockResolvedValueOnce({ data: [older], error: null });
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([...firstPage, older]);

  const entries = await EntryService.getEntries(userId);
  expect(supabase.from).toHaveBeenCalled();
  expect(entries).toHaveLength(501);
  expect(mockQuery.or).toHaveBeenCalledWith('created_at.lt.2026-03-06T12:00:00Z,and(created_at.eq.2026-03-06T12:00:00Z,id.lt.entry-499)');
  expect(deviceStorage.setEntries).toHaveBeenCalledWith(userId, [...firstPage, older]);
});

test('returns a local capture preserved during the locked server cache merge', async () => {
  const pending = { id: 'new-entry', user_id: userId, created_at: '2026-03-07T12:00:00Z', status: 'pending' };
  mockPage.mockResolvedValueOnce({ data: [], error: null });
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([pending]);
  const entries = await EntryService.getEntries(userId);
  expect(deviceStorage.setEntries).toHaveBeenCalledWith(userId, []);
  expect(entries.map(entry => entry.id)).toContain('new-entry');
});

test('reads the latest own cache after a server failure', async () => {
  const own = { id: 'new-entry', user_id: userId };
  mockPage.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([own, { id: 'other', user_id: 'other-user' }]);
  await expect(EntryService.getEntries(userId)).resolves.toEqual([own]);
  expect(deviceStorage.setEntries).not.toHaveBeenCalled();
});
