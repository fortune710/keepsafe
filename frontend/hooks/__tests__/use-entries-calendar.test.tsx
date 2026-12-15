import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEntries } from '../use-entries';
import { deviceStorage } from '@/services/device-storage';
import { EntryService } from '@/services/entry-service';
import { XpService } from '@/services/xp-service';

let mockEntriesChanged: ((event: { userId: string }) => void) | undefined;
jest.mock('@/services/entry-service', () => ({ EntryService: { getEntries: jest.fn().mockResolvedValue([]), createEntry: jest.fn().mockResolvedValue({ success: true }) } }));
jest.mock('@/services/xp-service', () => ({ XpService: { syncDeviceTimeZone: jest.fn().mockResolvedValue({}) } }));
jest.mock('@/services/device-storage', () => ({ deviceStorage: {
  on: jest.fn((event, callback) => { if (event === 'entriesChanged') mockEntriesChanged = callback; return jest.fn(); }),
  getEntries: jest.fn(),
  peekEntries: jest.fn(),
} }));
jest.mock('@/lib/supabase', () => ({ supabase: { channel: () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() {} }) } }));

beforeEach(() => {
  (XpService.syncDeviceTimeZone as jest.Mock).mockReset().mockResolvedValue({});
  (EntryService.createEntry as jest.Mock).mockClear();
  (deviceStorage.peekEntries as jest.Mock).mockReset().mockReturnValue(null);
  (deviceStorage.getEntries as jest.Mock).mockReset().mockResolvedValue(null);
  (EntryService.getEntries as jest.Mock).mockReset().mockResolvedValue([]);
});

test('syncs the device time zone before creating an entry directly', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  await act(async () => { await result.current.createEntry({} as any); });
  expect(XpService.syncDeviceTimeZone).toHaveBeenCalledWith('user-1');
  expect((XpService.syncDeviceTimeZone as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan((EntryService.createEntry as jest.Mock).mock.invocationCallOrder[0]);
});

test('does not create an entry when the time zone cannot be synced', async () => {
  (XpService.syncDeviceTimeZone as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  let response: { success: boolean } | undefined;
  await act(async () => { response = await result.current.createEntry({} as any); });
  expect(response?.success).toBe(false);
  expect(EntryService.createEntry).not.toHaveBeenCalled();
});

test('shows the signed-in user’s cached entries while the network request is pending', async () => {
  (deviceStorage.peekEntries as jest.Mock).mockReturnValue([
    { id: 'cached-entry', user_id: 'user-1', created_at: '2026-03-06T12:00:00Z' },
    { id: 'other-user-entry', user_id: 'user-2', created_at: '2026-03-06T12:00:00Z' },
  ]);
  (EntryService.getEntries as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  expect(result.current.entries.map(entry => entry.id)).toEqual(['cached-entry']);
  expect(result.current.isLoading).toBe(false);
});

test('hydrates entries from device storage when the memory cache is empty', async () => {
  (deviceStorage.getEntries as jest.Mock).mockResolvedValueOnce([{ id: 'disk-entry', user_id: 'user-1', created_at: '2026-03-06T12:00:00Z' }]);
  (EntryService.getEntries as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  await waitFor(() => expect(result.current.entries.map(entry => entry.id)).toContain('disk-entry'));
});

test('calendar entries refresh when an entry is saved locally', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([{ id: 'new-entry', user_id: 'user-1', created_at: '2026-03-06T12:00:00Z' }]);
  await act(async () => { mockEntriesChanged?.({ userId: 'user-1' }); });
  await waitFor(() => expect(result.current.entries.map(entry => entry.id)).toContain('new-entry'));
});

test('a local save does not discard older server entries absent from the partial cache', async () => {
  (EntryService.getEntries as jest.Mock).mockResolvedValueOnce([{ id: 'older-entry', user_id: 'user-1', created_at: '2026-02-25T12:00:00Z' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  await waitFor(() => expect(result.current.entries).toHaveLength(1));
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([{ id: 'new-entry', user_id: 'user-1', status: 'pending', created_at: '2026-03-06T12:00:00Z' }]);
  await act(async () => { mockEntriesChanged?.({ userId: 'user-1' }); });
  await waitFor(() => expect(result.current.entries.map(entry => entry.id)).toEqual(expect.arrayContaining(['older-entry', 'new-entry'])));
});

test('a storage notification does not replace a newer server entry with stale cached data', async () => {
  (EntryService.getEntries as jest.Mock).mockResolvedValueOnce([{ id: 'existing', user_id: 'user-1', created_at: '2026-03-07T12:00:00Z', text_content: 'updated' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  await waitFor(() => expect(result.current.entries).toHaveLength(1));
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([{ id: 'existing', user_id: 'user-1', created_at: '2026-03-06T12:00:00Z', text_content: 'stale' }]);
  await act(async () => { mockEntriesChanged?.({ userId: 'user-1' }); });
  await waitFor(() => expect((deviceStorage.getEntries as jest.Mock)).toHaveBeenCalledTimes(2));
  const entries = client.getQueryData<{ created_at: string }[]>(['entries', 'user-1']);
  expect(entries?.[0].created_at).toBe('2026-03-07T12:00:00Z');
});

test('does not regress a completed entry when storage still has a pending copy', async () => {
  (EntryService.getEntries as jest.Mock).mockResolvedValueOnce([{ id: 'entry-a', user_id: 'user-1', status: 'completed', created_at: '2026-03-06T12:00:00Z' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  await waitFor(() => expect(result.current.entries).toHaveLength(1));
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([{ id: 'entry-a', user_id: 'user-1', status: 'pending', created_at: '2026-03-06T12:00:00Z' }]);
  await act(async () => { mockEntriesChanged?.({ userId: 'user-1' }); });
  await waitFor(() => expect(deviceStorage.getEntries).toHaveBeenCalledTimes(2));
  expect(result.current.entries[0].status).toBe('completed');
});

test('updates a pending entry to processing from storage', async () => {
  (EntryService.getEntries as jest.Mock).mockResolvedValueOnce([{ id: 'entry-a', user_id: 'user-1', status: 'pending', created_at: '2026-03-06T12:00:00Z' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useEntries('user-1'), { wrapper });
  await waitFor(() => expect(result.current.entries).toHaveLength(1));
  (deviceStorage.getEntries as jest.Mock).mockResolvedValue([{ id: 'entry-a', user_id: 'user-1', status: 'processing', created_at: '2026-03-06T12:00:00Z' }]);
  await act(async () => { mockEntriesChanged?.({ userId: 'user-1' }); });
  await waitFor(() => expect(result.current.entries[0].status).toBe('processing'));
});
