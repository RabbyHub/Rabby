const { createConfig } = require('./build/create-config');

// webpack --env mode=<mode> --env target=<target>
// The package.json scripts pass both through build/run.js.
module.exports = (env = {}) => {
  if (env.mode === 'hot') {
    throw new Error('hot builds run in build/dev-server.js: yarn dev:hot');
  }
  return createConfig({ target: env.target, mode: env.mode });
};
