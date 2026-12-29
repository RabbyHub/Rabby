const IGNORE_MODULES = [
  '@rabby-wallet',
  'p-',
  '@keystonehq',
  '@walletconnect',
  'uint8arrays',
  'multiformats',
  'nanoid',
  'uuid',
  '@ethereumjs',
  '@debank',
].join('|');

const { swcOptions } = require('./build/swc-options');

// Tests compile with the swc options webpack ships with; `yarn typecheck`
// (whose tsconfig includes __tests__) does the type checking. @swc/jest emits
// CommonJS and hoists jest.mock() calls above the imports. Imports keep ES
// module order: all of them run before the test file's own statements. So a
// jest.mock factory may read a `const mockX` of the file only lazily, in a
// function or getter, and a mock that the code under test uses while it
// loads has to be created inside the factory. Exports are read-only getters,
// so jest.spyOn cannot replace one: mock the module with the rest of
// jest.requireActual and wrap the function there.
const swcJest = (ext) => ['@swc/jest', swcOptions(ext)];

/*
 * For a detailed explanation regarding each configuration property and type check, visit:
 * https://jestjs.io/docs/en/configuration.html
 */
module.exports = {
  // A map from regular expressions to module names or to arrays of module names that allow to stub out resources with a single module
  moduleNameMapper: {
    '\\.css$': '<rootDir>/__tests__/styleModuleMock.js',
    '^utils/(.*)$': '<rootDir>/src/utils/$1',
    '^utils': '<rootDir>/src/utils',
    '^consts/(.*)$': '<rootDir>/src/constant/$1',
    '^consts': '<rootDir>/src/constant',
    // antd's ES build; `antd` itself resolves to the CommonJS one in Jest.
    '^antd/es/(.*)$': '<rootDir>/node_modules/antd/lib/$1',
    // @ant-design/icons' CommonJS build requires `@ant-design/colors/es/generate`.
    '^@ant-design/colors/es/(.*)$':
      '<rootDir>/node_modules/@ant-design/colors/lib/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^ui/(.*)$': '<rootDir>/src/ui/$1',
    '^background/(.*)$': '<rootDir>/src/background/$1',
    '^@rabby-wallet/rabby-bridge$':
      '<rootDir>/node_modules/@rabby-wallet/rabby-bridge/dist/index.js',
    '^@rabby-wallet/staking-sdk$':
      '<rootDir>/node_modules/@rabby-wallet/staking-sdk/dist/index.js',
  },

  // A list of paths to directories that Jest should use to search for files in
  roots: ['<rootDir>/__tests__'],

  // The paths to modules that run some code to configure or set up the testing environment before each test
  setupFiles: ['<rootDir>/__tests__/setupTests.ts'],
  setupFilesAfterEnv: ['<rootDir>/__tests__/setupTestsAfterEnv.ts'],

  // The test environment that will be used for testing
  testEnvironment: 'jest-environment-jsdom',

  // The glob patterns Jest uses to detect test files
  testMatch: ['**/*.test.ts'],

  // An array of regexp pattern strings that are matched against all source file paths, matched files will skip transformation
  transformIgnorePatterns: [`<rootDir>/node_modules/(?!${IGNORE_MODULES})`],

  // A map from regular expressions to paths to transformers
  transform: {
    '^.+\\.tsx$': swcJest('tsx'),
    '^.+\\.ts$': swcJest('ts'),
    '^.+\\.js$': swcJest('js'),
    '^.+\\.(svg|png|jpg)$': '<rootDir>/svgTransform.js',
  },
};
