// eslint-disable-next-line @typescript-eslint/no-var-requires
const path = require('path');

// An asset import resolves to its file name. For an svg, `ReactComponent`
// (svgr's named export) renders an empty <svg> tagged with that name.
module.exports = {
  process(sourceText, sourcePath) {
    const name = JSON.stringify(path.basename(sourcePath));
    return {
      code: `
const React = require('react');
exports.__esModule = true;
exports.default = ${name};
exports.ReactComponent = (props) =>
  React.createElement('svg', Object.assign({ 'data-file': ${name} }, props));
`,
    };
  },
};
