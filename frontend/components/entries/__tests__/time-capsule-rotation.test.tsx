import React from 'react';
import { render } from '@testing-library/react-native';
import TimeCapsuleCard from '../time-capsule-card';

const mockCard = jest.fn((_props: { rotationKey?: string }) => null);
jest.mock('@/components/entries/vault-entry-card', () => (props: { rotationKey?: string }) => mockCard(props));
jest.mock('@/components/icons/lock-icon', () => ({ LockIcon: () => null }));

test('a capsule keeps the same rotation seed when its entry becomes visible', () => {
  const capsule = { id: 'capsule-1', entry_id: 'entry-1', user_id: 'user-1', status: 'locked', created_at: '2026-11-27T12:00:00Z', entry: null } as any;
  const screen = render(<TimeCapsuleCard capsule={capsule} onPress={jest.fn()} />);
  expect(mockCard.mock.calls.at(-1)?.[0].rotationKey).toBe('entry-1');
  screen.rerender(<TimeCapsuleCard capsule={{ ...capsule, status: 'unlocked', entry: { id: 'entry-1', created_at: '2026-11-27T11:59:00Z' } }} onPress={jest.fn()} />);
  expect(mockCard.mock.calls.at(-1)?.[0].rotationKey).toBe('entry-1');
});
