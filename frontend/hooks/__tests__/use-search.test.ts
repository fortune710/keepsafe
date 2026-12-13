import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useSearch } from '../use-search';
import { SearchService, SearchStreamEvent } from '@/services/search-service';

jest.mock('@/services/search-service', () => ({
  SearchService: {
    streamSearch: jest.fn(),
  },
}));

jest.mock('@/providers/auth-provider', () => ({
  useAuthContext: () => ({ user: { id: 'user-123' } }),
}));

jest.mock('@/constants/posthog', () => ({
  posthog: {
    capture: jest.fn(),
  },
}));

describe('useSearch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('streams status, delta, and final events into state', async () => {
    (SearchService.streamSearch as jest.Mock).mockImplementation(
      async ({ onEvent, onFinish }: { onEvent: (event: SearchStreamEvent) => void; onFinish: () => void }) => {
        onEvent({ type: 'status', text: 'Searching your memories...' });
        onEvent({ type: 'delta', text: 'Hello ' });
        onEvent({ type: 'delta', text: 'world' });
        onEvent({ type: 'final', text: 'Hello world' });
        onFinish();
      }
    );

    const { result } = renderHook(() => useSearch());

    await act(async () => {
      await result.current.startSearch('hello');
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.loadingText).toBe('');
    expect(result.current.messages.length).toBe(2);
    expect(result.current.messages[0].role).toBe('user');
    expect(result.current.messages[1].role).toBe('assistant');
    expect(result.current.messages[1].content).toBe('Hello world');
  });

  it('stores results events separately from the answer', async () => {
    (SearchService.streamSearch as jest.Mock).mockImplementation(
      async ({ onEvent, onFinish }: { onEvent: (event: SearchStreamEvent) => void; onFinish: () => void }) => {
        onEvent({ type: 'delta', text: 'Results:' });
        onEvent({ type: 'results', entries: [{ entry_id: '1', type: 'photo' }] });
        onEvent({ type: 'final', text: 'Done' });
        onFinish();
      }
    );

    const { result } = renderHook(() => useSearch());

    await act(async () => {
      await result.current.startSearch('hello');
    });

    const assistantMessage = result.current.messages.find((m) => m.role === 'assistant');
    expect(assistantMessage?.content).toBe('Done');
    expect(assistantMessage?.entries).toEqual([{ entry_id: '1', type: 'photo' }]);
  });

  it('keeps streamed status updates as ordered activity steps for each search', async () => {
    let sendEvent!: (event: SearchStreamEvent) => void;
    let finish!: () => void;
    (SearchService.streamSearch as jest.Mock).mockImplementation(({ onEvent, onFinish }) => {
      sendEvent = onEvent;
      return new Promise<void>((resolve) => { finish = () => { onFinish(); resolve(); }; });
    });
    const { result } = renderHook(() => useSearch());
    let request!: Promise<void>;
    act(() => { request = result.current.startSearch('memories'); });
    act(() => {
      sendEvent({ type: 'status', text: 'Finding memories' });
      sendEvent({ type: 'status', text: 'Finding memories' });
      sendEvent({ type: 'status', text: 'Preparing results' });
    });
    expect(result.current.messages[1].activity).toMatchObject({ working: true, steps: [
      { type: 'step', label: 'Finding memories', status: 'complete' },
      { type: 'step', label: 'Preparing results', status: 'active' },
    ] });
    await act(async () => { finish(); await request; });
    expect(result.current.messages[1].activity).toMatchObject({ working: false, steps: [
      { status: 'complete' }, { status: 'complete' },
    ] });
  });

  it('stops the activity when a search fails', async () => {
    (SearchService.streamSearch as jest.Mock).mockImplementation(async ({ onEvent, onError }) => {
      onEvent({ type: 'status', text: 'Finding memories' });
      onError(new Error('Search failed'));
    });
    const { result } = renderHook(() => useSearch());
    await act(async () => { await result.current.startSearch('memories'); });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBe('Search failed');
    expect(result.current.messages[1].activity?.working).toBe(false);
  });

  it('shows the final answer when no text was streamed', async () => {
    (SearchService.streamSearch as jest.Mock).mockImplementation(async ({ onEvent, onFinish }) => {
      onEvent({ type: 'status', text: 'Summarizing the results...' });
      onEvent({ type: 'final', text: 'I had trouble generating a detailed explanation.' });
      onFinish();
    });
    const { result } = renderHook(() => useSearch());
    await act(async () => { await result.current.startSearch('memories'); });
    expect(result.current.messages[1].content).toBe('I had trouble generating a detailed explanation.');
    expect(result.current.messages[1].activity?.working).toBe(false);
  });

  it('uses the final answer after a partial stream and retains earlier result cards', async () => {
    (SearchService.streamSearch as jest.Mock).mockImplementation(async ({ onEvent, onFinish }) => {
      onEvent({ type: 'delta', text: 'Partial' });
      onEvent({ type: 'results', entries: [{ entry_id: '1', type: 'photo' }] });
      onEvent({ type: 'final', text: 'Complete answer' });
      onFinish();
    });
    const { result } = renderHook(() => useSearch());
    await act(async () => { await result.current.startSearch('memories'); });
    expect(result.current.messages[1].content).toContain('Complete answer');
    expect(result.current.messages[1].content).not.toContain('Partial');
    expect(result.current.messages[1].entries).toEqual([{ entry_id: '1', type: 'photo' }]);
  });

  it('does not treat a JSON fence in the answer as a results event', async () => {
    const answer = 'Example:\n\n```json\n{"example":true}\n```';
    (SearchService.streamSearch as jest.Mock).mockImplementation(async ({ onEvent, onFinish }) => {
      onEvent({ type: 'delta', text: answer });
      onEvent({ type: 'final', text: answer });
      onEvent({ type: 'results', entries: [{ entry_id: '1', type: 'photo' }] });
      onFinish();
    });
    const { result } = renderHook(() => useSearch());
    await act(async () => { await result.current.startSearch('memories'); });
    const content = result.current.messages[1].content;
    expect(content.match(/"example":true/g)).toHaveLength(1);
    expect(result.current.messages[1].entries).toEqual([{ entry_id: '1', type: 'photo' }]);
  });

  it('does not let a failed request overwrite a retry', async () => {
    let failFirst!: (error: Error) => void;
    let rejectFirst!: (error: Error) => void;
    let finishRetry!: () => void;
    (SearchService.streamSearch as jest.Mock)
      .mockImplementationOnce(({ onError }) => {
        failFirst = onError;
        return new Promise<void>((_, reject) => { rejectFirst = reject; });
      })
      .mockImplementationOnce(({ onEvent, onFinish }) => new Promise<void>((resolve) => {
        finishRetry = () => { onEvent({ type: 'final', text: 'Retry succeeded' }); onFinish(); resolve(); };
      }));
    const { result } = renderHook(() => useSearch());
    let first!: Promise<void>;
    let retry!: Promise<void>;
    act(() => { first = result.current.startSearch('first'); });
    act(() => { failFirst(new Error('First failed')); });
    act(() => { retry = result.current.startSearch('retry'); });
    await act(async () => { rejectFirst(new Error('First failed')); await first; });
    expect(result.current.isLoading).toBe(true);
    expect(result.current.error).toBeNull();
    await act(async () => { finishRetry(); await retry; });
    expect(result.current.messages.at(-1)?.content).toBe('Retry succeeded');
  });
});
