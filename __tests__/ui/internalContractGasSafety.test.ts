import { readFileSync } from 'fs';
import { resolve } from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import BigNumber from 'bignumber.js';

import {
  calcGasLimit,
  shouldPreserveExactInternalGas,
} from '@/utils/transaction';

jest.mock('@/i18n', () => ({
  __esModule: true,
  default: {
    t: (key: string) => key,
  },
}));

jest.mock('consts', () => ({
  CAN_ESTIMATE_L1_FEE_CHAINS: [],
  DEFAULT_GAS_LIMIT_BUFFER: 0.95,
  DEFAULT_GAS_LIMIT_RATIO: 1.5,
  GASPRICE_RANGE: {},
  KEYRING_CATEGORY_MAP: {},
  MINIMUM_GAS_LIMIT: 21000,
  SAFE_GAS_LIMIT_BUFFER: {},
  SAFE_GAS_LIMIT_RATIO: {},
}));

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

describe('shouldPreserveExactInternalGas', () => {
  test('preserves exact gas only for native SendMax or explicit isSend', () => {
    expect(
      shouldPreserveExactInternalGas(
        { gas: '0x5208', data: '0x' },
        'internal',
        'internal'
      )
    ).toBe(true);
    expect(
      shouldPreserveExactInternalGas(
        { gas: '0xc350', data: '0xa9059cbb00', isSend: true },
        'internal',
        'internal'
      )
    ).toBe(true);
  });

  test('does not bypass safety ratio for internal Swap, Bridge, or contract calls', () => {
    expect(
      shouldPreserveExactInternalGas(
        { gas: '0x33450', data: '0x07ed237900112233' },
        'internal',
        'internal'
      )
    ).toBe(false);
    expect(
      shouldPreserveExactInternalGas(
        { gas: '0x33450', data: '0x', isSwap: true },
        'internal',
        'internal'
      )
    ).toBe(false);
    expect(
      shouldPreserveExactInternalGas(
        { gas: '0x33450', data: '0x', isBridge: true } as any,
        'internal',
        'internal'
      )
    ).toBe(false);
  });
});

describe('calcGasLimit safety ratio and zero gas_ratio floor', () => {
  const chain = { id: 8453, enum: 'BASE', serverId: 'base' } as any;
  const wallet = {
    requestETHRpc: jest.fn().mockResolvedValue({ gasLimit: '0x1c9c380' }),
  } as any;

  test('raises tight aggregator tx.gas up to 1.5x simulated gasUsed', async () => {
    const res = await calcGasLimit({
      chain,
      tx: {
        chainId: 8453,
        from: '0x1111111111111111111111111111111111111111',
        to: '0x2222222222222222222222222222222222222222',
        nonce: '0x1',
        value: '0x0',
        data: '0x07ed237900',
        gas: '0x33450', // 210,000 tight aggregator gas
      },
      gas: new BigNumber(200000),
      selectedGas: { price: 1e9 } as any,
      nativeTokenBalance: '1000000000000000000', // 1 ETH
      explainTx: { gas: { gas_ratio: 1.5 } } as any,
      needRatio: true,
      wallet,
    });
    // 200,000 * 1.5 = 300,000 (0x493e0) > 210,000
    expect(Number(res.gasLimit)).toBe(300000);
    expect(res.recommendGasLimitRatio).toBe(1.5);
  });

  test('never drops ratio below 1 when balance is tight and pre_exec gas_ratio is 0', async () => {
    const res = await calcGasLimit({
      chain,
      tx: {
        chainId: 8453,
        from: '0x1111111111111111111111111111111111111111',
        to: '0x2222222222222222222222222222222222222222',
        nonce: '0x1',
        value: '0x0',
        data: '0x07ed237900',
      },
      gas: new BigNumber(200000),
      selectedGas: { price: 10e9 } as any,
      nativeTokenBalance: '2100000000000000', // 0.0021 ETH: enough for 1.0x (0.002), < 1.5x (0.003)
      explainTx: { gas: { gas_ratio: 0 } } as any,
      needRatio: true,
      wallet,
    });
    expect(Number(res.gasLimit)).toBe(200000);
    expect(res.recommendGasLimitRatio).toBe(1);
  });
});

describe('SignTx getSimulationGas internal contract vs SendMax', () => {
  const code = readCallback(
    'ui/views/Approval/components/SignTx.tsx',
    'getSimulationGas'
  );

  function createCtx(origin = 'internal') {
    const calcGasLimitMock = jest.fn().mockResolvedValue({
      gasLimit: '0x493e0',
      recommendGasLimitRatio: 1.5,
    });
    const ctx: Record<string, any> = {
      BigNumber,
      intToHex: (n: number) => `0x${n.toString(16)}`,
      origin,
      INTERNAL_REQUEST_ORIGIN: 'internal',
      chainId: 8453,
      chain: { id: 8453 },
      selectedGas: { price: 1e9 },
      nativeTokenBalance: '1000000000000000000',
      gasToken: { decimals: 18 },
      checkTxValueInBalance: true,
      isGnosisAccount: false,
      isCoboArugsAccount: false,
      wallet: {
        getRecommendGas: jest.fn().mockResolvedValue({
          gas: 200000,
          needRatio: true,
          gasUsed: 200000,
        }),
      },
      calcGasLimit: calcGasLimitMock,
    };
    ctx.getSimulationGas = runInNewContext(code, ctx);
    return { ctx, calcGasLimitMock };
  }

  test('runs calcGasLimit for internal Swap/Bridge contract call with aggregator gas', async () => {
    const { ctx, calcGasLimitMock } = createCtx('internal');
    const out = await ctx.getSimulationGas(
      { gas: { success: true, gas_used: 200000, gas_limit: 200000 } },
      { gas: '0x33450', data: '0x07ed2379deadbeef' },
      true
    );
    expect(calcGasLimitMock).toHaveBeenCalledTimes(1);
    expect(out.nextGasLimit).toBe('0x493e0');
    expect(out.nextRecommendGasLimitRatio).toBe(1.5);
  });

  test('preserves exact tx.gas for internal SendMax native transfer', async () => {
    const { ctx, calcGasLimitMock } = createCtx('internal');
    const out = await ctx.getSimulationGas(
      { gas: { success: true, gas_used: 21000, gas_limit: 21000 } },
      { gas: '0x5208', data: '0x' },
      true
    );
    expect(calcGasLimitMock).not.toHaveBeenCalled();
    expect(out.nextGasLimit).toBe('0x5208');
    expect(out.nextRecommendGasLimitRatio).toBe(1);
  });
});
