import { getDefaultAvatarUrl } from '../utils';

test('preserves reserved characters in the avatar seed', () => {
  const url = new URL(getDefaultAvatarUrl('Alex#Sam & Jo'));
  expect(url.searchParams.get('seed')).toBe('Alex#Sam & Jo');
  expect(url.hash).toBe('');
});
