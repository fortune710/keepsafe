const { getPostHogExpoConfig } = require('posthog-react-native/metro');
const { withUniwindConfig } = require('uniwind/metro');

// Local and development bundles use Expo's normal Metro configuration.
const config = getPostHogExpoConfig(__dirname, {
  enabled: process.env.POSTHOG_UPLOAD_SYMBOLS === '1',
});

module.exports = withUniwindConfig(config, {
  cssEntryFile: './global.css',
  dtsFile: './src/uniwind-types.d.ts',
});
