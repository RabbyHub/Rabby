/**
 * swc options for the extension's own code. webpack (build/create-config.js)
 * and jest (jest.config.js) both compile with them, so tests run the code
 * that ships. swc only strips types and compiles JSX; tsrs type-checks.
 *
 * The options reproduce what tsc emitted for tsconfig.json (target ES2020,
 * experimentalDecorators, jsx: react).
 */

// swc does not pick a parser from the file name.
const PARSERS = {
  ts: { syntax: 'typescript', decorators: true },
  tsx: { syntax: 'typescript', tsx: true, decorators: true },
  js: { syntax: 'ecmascript', jsx: true },
};

/**
 * @param {'ts' | 'tsx' | 'js'} ext the extension of the files to compile
 * @param {{ react?: object }} [extra] options added to the React transform
 */
const swcOptions = (ext, { react } = {}) => ({
  jsc: {
    parser: PARSERS[ext],
    target: 'es2020',
    transform: {
      // Below ES2022 tsc assigns class fields in the constructor. swc's
      // default defines them, which resets a field a base constructor set.
      useDefineForClassFields: false,
      // background/controller marks RPC methods PRIVATE, SAFE or APPROVAL
      // with @Reflect.metadata; rpcFlow reads the marks.
      legacyDecorator: true,
      decoratorMetadata: true,
      react: { runtime: 'classic', ...react },
    },
  },
});

module.exports = { swcOptions };
