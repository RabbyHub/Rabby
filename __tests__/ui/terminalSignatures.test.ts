// The repository's Jest testMatch discovers only *.test.ts. Scope each
// TSX suite's hooks and module mocks as if it were discovered separately.
describe('Terminal action cards', () => {
  jest.isolateModules(() => require('./terminalActionCards.test'));
});

describe('Terminal signatures flow', () => {
  jest.isolateModules(() => require('./terminalSignaturesFlow.test'));
});

describe('useParsedSigningAction and displayPayloadStore', () => {
  jest.isolateModules(() => require('./useParsedSigningAction.test'));
});
