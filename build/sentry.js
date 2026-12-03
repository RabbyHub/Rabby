const path = require('path');

const { sentryWebpackPlugin } = require('@sentry/webpack-plugin');

// Uploads the build's source maps to Sentry, then deletes them from the build.
const createSentryWebpackPlugin = ({ outputPath, release }) =>
  sentryWebpackPlugin({
    org: process.env.SENTRY_ORG,
    project: process.env.SENTRY_PROJECT,
    authToken: process.env.SENTRY_AUTH_TOKEN,
    telemetry: false,
    release: {
      name: release,
    },
    sourcemaps: {
      assets: path.join(outputPath, '**/*.{js,map}'),
      filesToDeleteAfterUpload: path.join(outputPath, '**/*.map'),
    },
  });

module.exports = {
  createSentryWebpackPlugin,
};
