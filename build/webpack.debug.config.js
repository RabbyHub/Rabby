const webpack = require('webpack');
const path = require('path');
const SecSDK = require('@rabby-wallet/warden-for-js').WardenPlugin;

const config = {
  mode: 'production',
  devtool: false,
  performance: {
    maxEntrypointSize: 2500000,
    maxAssetSize: 2500000,
  },
  optimization: {
    // Warden needs separate module factories for third-party JSON files.
    concatenateModules: false,
  },
  plugins: [
    new webpack.DefinePlugin({
      'process.env.BUILD_ENV': JSON.stringify('PRO'),
      'process.env.DEBUG': true,
    }),
    true &&
      new SecSDK({
        dev: false,
        forceCheck: false,
      }),
  ].filter(Boolean),
};

module.exports = config;
