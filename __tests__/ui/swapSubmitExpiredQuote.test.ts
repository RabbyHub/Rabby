import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { isSwapQuoteExpired, SWAP_QUOTE_MAX_AGE_MS } from '@/ui/utils/quote';

// Exercise the actual callbacks without loading the unrelated wallet UI.
const filename = path.resolve(
  __dirname,
  '../../src/ui/views/Swap/Component/Main.tsx'
);
const source = ts.createSourceFile(
  filename,
  fs.readFileSync(filename, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX
);
const callbacks: Record<string, string> = {};
const visit = (node: ts.Node) => {
  if (
    ts.isVariableDeclaration(node) &&
    ['refreshQuoteIfExpired', 'handleSwap'].includes(
      node.name.getText(source)
    ) &&
    node.initializer &&
    ts.isCallExpression(node.initializer)
  ) {
    callbacks[
      node.name.getText(source)
    ] = node.initializer.arguments[0].getText(source);
  }
  ts.forEachChild(node, visit);
};
visit(source);
if (!callbacks.refreshQuoteIfExpired || !callbacks.handleSwap) {
  throw new Error('Cannot locate Swap submit callbacks');
}
const compiled = ts.transpileModule(
  `const refreshQuoteIfExpired = ${callbacks.refreshQuoteIfExpired};
   const handleSwap = ${callbacks.handleSwap};`,
  { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
).outputText;

const NOW = 1_700_000_000_000;

function setup(overrides: Record<string, unknown> = {}) {
  const scope = {
    isSupportedChain: true,
    isWrapToken: false,
    activeProvider: { quote: {} },
    shouldTwoStepSwap: false,
    isApprove: false,
    activeQuoteFetchedAt: NOW - SWAP_QUOTE_MAX_AGE_MS - 1,
    isSwapQuoteExpired,
    message: { info: jest.fn() },
    t: (key: string) => key,
    refreshExpiredQuote: jest.fn(),
    submitTxRef: { current: false },
    setQuoteRefreshLocked: jest.fn(),
    isTab: true,
    receiveToken: undefined,
    canUseDirectSubmitTx: false,
    gotoSwap: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  const run = new Function(
    ...Object.keys(scope),
    `${compiled}; return { refreshQuoteIfExpired, handleSwap };`
  )(...Object.values(scope)) as {
    refreshQuoteIfExpired: () => boolean;
    handleSwap: () => Promise<void>;
  };
  return { ...run, scope };
}

describe('Swap submit with an expired quote', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('requotes instead of submitting when the quote is older than 15s', async () => {
    const { handleSwap, scope } = setup();

    await handleSwap();

    expect(scope.message.info).toHaveBeenCalledWith(
      'page.swap.price-expired-refresh-quote'
    );
    expect(scope.refreshExpiredQuote).toHaveBeenCalledTimes(1);
    expect(scope.gotoSwap).not.toHaveBeenCalled();
    expect(scope.setQuoteRefreshLocked).not.toHaveBeenCalled();
    expect(scope.submitTxRef.current).toBe(false);
  });

  it('requotes when the quote time is unknown', () => {
    const { refreshQuoteIfExpired, scope } = setup({
      activeQuoteFetchedAt: undefined,
    });

    expect(refreshQuoteIfExpired()).toBe(true);
    expect(scope.refreshExpiredQuote).toHaveBeenCalledTimes(1);
  });

  it('submits a quote that is still within 15s', async () => {
    const { handleSwap, scope } = setup({
      activeQuoteFetchedAt: NOW - SWAP_QUOTE_MAX_AGE_MS,
    });

    await handleSwap();

    expect(scope.message.info).not.toHaveBeenCalled();
    expect(scope.refreshExpiredQuote).not.toHaveBeenCalled();
    expect(scope.gotoSwap).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a wrap swap', { isWrapToken: true }],
    ['an unsupported chain', { isSupportedChain: false }],
    ['the approve-only step', { shouldTwoStepSwap: true, isApprove: true }],
    ['no selected quote', { activeProvider: undefined }],
  ])('does not requote for %s', (_, overrides) => {
    const { refreshQuoteIfExpired, scope } = setup(overrides);

    expect(refreshQuoteIfExpired()).toBe(false);
    expect(scope.message.info).not.toHaveBeenCalled();
    expect(scope.refreshExpiredQuote).not.toHaveBeenCalled();
  });
});
