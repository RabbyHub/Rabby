const paths = require('./paths');

// Where the extension runs. Each name is also its folder under src/manifest/.
// MV3 builds go to dist/, MV2 builds to dist-mv2/.
const TARGETS = {
  'chrome-mv3': { isMv3: true, isFirefox: false },
  'firefox-mv2': { isMv3: false, isFirefox: true },
  // only `yarn build:sourcemap` still builds it
  'chrome-mv2': { isMv3: false, isFirefox: false },
};

const getTarget = (name) => {
  if (!Object.prototype.hasOwnProperty.call(TARGETS, name)) {
    throw new Error(
      `Unknown build target ${JSON.stringify(
        name
      )}, expected one of: ${Object.keys(TARGETS).join(', ')}`
    );
  }
  const target = TARGETS[name];
  return {
    name,
    ...target,
    outputPath: target.isMv3 ? paths.dist : paths.distMv2,
  };
};

module.exports = { TARGETS, getTarget };
