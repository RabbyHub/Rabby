// Empties a target's output folder: node build/clean.js [target]
// (chrome-mv3 when no target is given). build/run.js calls it before each build.
const fs = require('fs');
const path = require('path');

const { getTarget } = require('./targets');

const clean = (targetName) => {
  const { outputPath } = getTarget(targetName);
  fs.mkdirSync(outputPath, { recursive: true });
  for (const entry of fs.readdirSync(outputPath)) {
    fs.rmSync(path.join(outputPath, entry), { recursive: true, force: true });
  }
};

if (require.main === module) {
  clean(process.argv[2] || 'chrome-mv3');
}

module.exports = { clean };
