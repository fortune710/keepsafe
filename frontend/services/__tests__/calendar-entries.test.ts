import { EntryService } from '../entry-service';
import { deviceStorage } from '../device-storage';
import { supabase } from '@/lib/supabase';

const mockRange = jest.fn();
const mockQuery = { select: jest.fn(), eq: jest.fn(), order: jest.fn(), range: mockRange };
jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn(() => mockQuery) } }));
jest.mock('../device-storage', () => ({ deviceStorage: { getEntries: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.select.mockReturnValue(mockQuery);
  mockQuery.eq.mockReturnValue(mockQuery);
  mockQuery.order.mockReturnValue(mockQuery);
});

test('loads every server page even when a partial local cache exists', async () => {
  const userId = 'ed0bd85c-faa5-4388-a255-f9cbb875321f';
  const firstPage = Array.from({ length: 500 }, (_, index) => ({ id: `entry-${index}`, user_id: userId, created_at: '2026-03-06T12:00:00Z' }));
  const older = { id: 'older-entry', user_id: userId, created_at: '2026-02-25T12:00:00Z' };
  const pending = { id: 'pending-entry', user_id: userId, created_at: '2026-03-07T12:00:00Z', status: 'pending' };
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([pending]);
  mockRange.mockResolvedValueOnce({ data: firstPage, error: null }).mockResolvedValueOnce({ data: [older], error: null });

  const entries = await EntryService.getEntries(userId);
  expect(supabase.from).toHaveBeenCalled();
  expect(entries.map(entry => entry.id)).toEqual(expect.arrayContaining(['entry-0', 'older-entry', 'pending-entry']));
  expect(mockRange).toHaveBeenCalledTimes(2);
});

test('includes an entry saved locally while the server query is in flight', async () => {
  const userId = 'ed0bd85c-faa5-4388-a255-f9cbb875321f';
  const pending = { id: 'new-entry', user_id: userId, created_at: '2026-03-07T12:00:00Z', status: 'pending' };
  (deviceStorage.getEntries as jest.Mock).mockResolvedValueOnce([]).mockResolvedValue([pending]);
  mockRange.mockResolvedValueOnce({ data: [], error: null });
  const entries = await EntryService.getEntries(userId);
  expect(entries.map(entry => entry.id)).toContain('new-entry');
});
