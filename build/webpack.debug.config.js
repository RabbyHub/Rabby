const webpack = require('webpack');
const { WardenPlugin } = require('@rabby-wallet/warden-for-js');

const config = {
  mode: 'production',
  devtool: false,
  performance: {
    maxEntrypointSize: 2500000,
    maxAssetSize: 2500000,
  },
  optimization: {
    // Keep third-party JSON in separate module factories for Warden's package policies.
    concatenateModules: false,
  },
  plugins: [
    new webpack.DefinePlugin({
      'process.env.BUILD_ENV': JSON.stringify('PRO'),
      'process.env.DEBUG': true,
    }),
    new WardenPlugin({ dev: false }),
  ],
};

module.exports = config;
