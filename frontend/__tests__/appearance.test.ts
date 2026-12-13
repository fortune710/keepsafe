import appConfig from '../app.json';

test('uses the light appearance so beUI matches the rest of the app on dark devices', () => {
  expect(appConfig.expo.userInterfaceStyle).toBe('light');
});
