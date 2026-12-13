import { formatHex, parseHex } from '../color';

test.each(['#11223301', '#112233fe', '#11223380'])('preserves the alpha byte of %s', (hex) => {
  expect(formatHex(parseHex(hex)!)).toBe(hex);
});
