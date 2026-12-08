import { readFileSync } from 'fs';
import { resolve } from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';

import {
  BRIDGE_QUOTE_MAX_AGE_MS,
  isBridgeQuoteExpired,
} from '@/ui/views/Bridge/utils/bridgeQuote';

function readCallback(file: string, targetName: string) {
  const filename = resolve(__dirname, '../../src', file);
  const source = ts.createSourceFile(
    filename,
    readFileSync(filename, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  let compiled = '';
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const name = node.name.getText(source);
      if (name === targetName) {
        const value = ts.isCallExpression(node.initializer)
          ? node.initializer.arguments[0]
          : node.initializer;
        compiled = ts.transpileModule(`(${value.getText(source)})`, {
          compilerOptions: { target: ts.ScriptTarget.ES2020 },
        }).outputText;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return compiled;
}

describe('isBridgeQuoteExpired', () => {
  test('treats quotes older than 30s as expired and fresh quotes as valid', () => {
    const now = 1_700_000_000_000;
    expect(isBridgeQuoteExpired(undefined, now)).toBe(false);
    expect(
      isBridgeQuoteExpired({ fetchedAt: now - BRIDGE_QUOTE_MAX_AGE_MS }, now)
    ).toBe(false);
    expect(
      isBridgeQuoteExpired(
        { fetchedAt: now - BRIDGE_QUOTE_MAX_AGE_MS - 1 },
        now
      )
    ).toBe(true);
  });
});

describe('BridgeContent refreshIfBridgeQuoteExpired submission guard', () => {
  const code = readCallback(
    'ui/views/Bridge/Component/BridgeContent.tsx',
    'refreshIfBridgeQuoteExpired'
  );

  function createFixture(overrides: Record<string, any> = {}) {
    const mutateTxs = jest.fn();
    const resumeQuoteRefresh = jest.fn();
    const info = jest.fn();
    const ctx: Record<string, any> = {
      selectedBridgeQuote: {
        bridge_id: 'socket',
        fetchedAt: Date.now() - 45_000,
      },
      quoteRefreshCountdown: null,
      isBridgeQuoteExpired,
      buildBridgeTxsTimerRef: { current: null },
      builtBridgeTxsKeyRef: { current: 'cached-key' },
      prefetchedBridgeTxsKeyRef: { current: 'prefetched-key' },
      mutateTxs,
      message: { info },
      t: (k: string) => k,
      resumeQuoteRefresh,
      clearTimeout,
      ...overrides,
    };
    ctx.refreshIfBridgeQuoteExpired = runInNewContext(code, ctx);
    return { ctx, mutateTxs, resumeQuoteRefresh, info };
  }

  test('blocks signing an expired bridge quote, clears cached txs, and triggers refresh', () => {
    const { ctx, mutateTxs, resumeQuoteRefresh, info } = createFixture();
    expect(ctx.refreshIfBridgeQuoteExpired()).toBe(true);
    expect(ctx.builtBridgeTxsKeyRef.current).toBe('');
    expect(ctx.prefetchedBridgeTxsKeyRef.current).toBe('');
    expect(mutateTxs).toHaveBeenCalledWith([]);
    expect(info).toHaveBeenCalledWith('page.bridge.price-expired-refresh-route');
    expect(resumeQuoteRefresh).toHaveBeenCalledTimes(1);
  });

  test('allows fresh bridge quote through without resetting cached txs', () => {
    const { ctx, mutateTxs, resumeQuoteRefresh } = createFixture({
      selectedBridgeQuote: {
        bridge_id: 'socket',
        fetchedAt: Date.now() - 5_000,
      },
      quoteRefreshCountdown: { startedAt: 1, deadline: 2, expired: false },
    });
    expect(ctx.refreshIfBridgeQuoteExpired()).toBe(false);
    expect(ctx.builtBridgeTxsKeyRef.current).toBe('cached-key');
    expect(mutateTxs).not.toHaveBeenCalled();
    expect(resumeQuoteRefresh).not.toHaveBeenCalled();
  });

  test('keeps 30s auto-refresh timer active even for manually selected bridge quotes', () => {
    const setSelectedCode = readCallback(
      'ui/views/Bridge/hooks/token.tsx',
      'setSelectedBridgeQuote'
    );
    const setQuoteRefreshCountdown = jest.fn();
    const setOriSelectedBridgeQuote = jest.fn();
    const setTimeoutMock = jest.fn(() => 99);
    const ctx: Record<string, any> = {
      quoteRefreshLockedRef: { current: false },
      quoteFetchingRef: { current: false },
      depositFlowActiveRef: { current: false },
      expiredTimer: { current: undefined },
      latestSelectedBridgeQuoteRef: { current: undefined },
      setQuoteRefreshCountdown,
      setOriSelectedBridgeQuote,
      setPending: jest.fn(),
      setRefreshId: jest.fn(),
      Date,
      setTimeout: setTimeoutMock,
      clearTimeout,
    };
    const fn = runInNewContext(setSelectedCode, ctx);
    fn({ bridge_id: 'rfq-vault-executor', manualClick: true });
    expect(setTimeoutMock).toHaveBeenCalledTimes(1);
    expect(ctx.expiredTimer.current).toBe(99);
  });
});
