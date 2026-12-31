import { CHAINS_ENUM } from '@/types/chain';
import type { Result } from '@rabby-wallet/rabby-security-engine';
import { Level } from '@rabby-wallet/rabby-security-engine/dist/rules';
import {
  HYPER_EVM_BIG_BLOCK_GAS_LIMIT,
  HYPER_EVM_SMALL_BLOCK_GAS_LIMIT,
} from '@/utils/hyperEvm';
import { computeTerminalGasLimit } from '@/ui/terminal/pages/Security/Signatures/TerminalGasSelector';
import { evaluateTerminalSecurityGroups } from '@/ui/terminal/pages/Security/Signatures/useTerminalSecurityEngine';

const makeResult = (
  id: string,
  level: Level,
  overrides: Partial<Result> = {}
): Result => ({
  id,
  level,
  value: true,
  valueDescription: `Rule ${id} (${level})`,
  valueDefine: { type: 'boolean' },
  enable: true,
  threshold: {},
  ...overrides,
});

describe('computeTerminalGasLimit (Popup calcGasLimit parity)', () => {
  test('applies 1.5x ratio on Ethereum and caps at ETH single-tx gas limit 16,777,216', () => {
    const normal = computeTerminalGasLimit({
      chain: { id: 1, enum: CHAINS_ENUM.ETH },
      baseEstimate: 100_000n,
    });
    expect(normal.gasLimit).toBe(150_000n);
    expect(normal.maxGasLimit).toBe(16_777_216n);

    const capped = computeTerminalGasLimit({
      chain: { id: 1, enum: CHAINS_ENUM.ETH },
      baseEstimate: 15_000_000n,
    });
    expect(capped.gasLimit).toBe(16_777_216n);
    expect(capped.maxGasLimit).toBe(16_777_216n);
  });

  test('applies chain-specific SAFE_GAS_LIMIT_RATIO on Moonbeam (2x)', () => {
    const result = computeTerminalGasLimit({
      chain: { id: 1284, enum: CHAINS_ENUM.MOBM },
      baseEstimate: 100_000n,
    });
    expect(result.gasLimit).toBe(200_000n);
  });

  test('relaxes ratio to preExec gas_ratio when native balance cannot cover 1.5x gas', () => {
    const result = computeTerminalGasLimit({
      chain: { id: 1, enum: CHAINS_ENUM.ETH },
      baseEstimate: 100_000n,
      preExecGasRatio: 1.1,
      gasPriceWei: 1_000_000_000n, // 1 Gwei
      nativeBalanceWei: 120_000_000_000_000n, // covers 120k gas, short of 150k
      txValueWei: 0n,
    });
    expect(result.gasLimit).toBe(110_000n);
  });

  test('clamps gas limit using latest block gas limit buffer', () => {
    const result = computeTerminalGasLimit({
      chain: { id: 42161, enum: CHAINS_ENUM.ARBITRUM },
      baseEstimate: 9_000_000n,
      blockGasLimit: 10_000_000n,
    });
    expect(result.gasLimit).toBe(9_500_000n);
  });

  test('rejects unmineable dApp tx.gas above cap while honoring valid tx.gas', () => {
    const oversized = computeTerminalGasLimit({
      chain: { id: 1, enum: CHAINS_ENUM.ETH },
      baseEstimate: 100_000n,
      explicitGas: 25_000_000n,
    });
    expect(oversized.gasLimit).toBe(150_000n);

    const valid = computeTerminalGasLimit({
      chain: { id: 1, enum: CHAINS_ENUM.ETH },
      baseEstimate: 100_000n,
      explicitGas: 200_000n,
    });
    expect(valid.gasLimit).toBe(200_000n);
  });

  test('enforces HyperEVM small-block (3M) vs big-block (30M) gas caps', () => {
    const smallBlock = computeTerminalGasLimit({
      chain: { id: 999, enum: 'HYPER' as CHAINS_ENUM },
      baseEstimate: 2_500_000n,
      hyperEvmGasLimit: BigInt(HYPER_EVM_SMALL_BLOCK_GAS_LIMIT),
    });
    expect(smallBlock.gasLimit).toBe(3_000_000n);
    expect(smallBlock.maxGasLimit).toBe(3_000_000n);

    const bigBlock = computeTerminalGasLimit({
      chain: { id: 999, enum: 'HYPER' as CHAINS_ENUM },
      baseEstimate: 2_500_000n,
      hyperEvmGasLimit: BigInt(HYPER_EVM_BIG_BLOCK_GAS_LIMIT),
    });
    expect(bigBlock.gasLimit).toBe(3_750_000n);
    expect(bigBlock.maxGasLimit).toBe(30_000_000n);
  });
});

describe('evaluateTerminalSecurityGroups (Security Engine parity)', () => {
  test('FORBIDDEN hard-blocks, is non-ignorable, and cannot be relaxed by SAFE or acknowledgedKeys', () => {
    const groups = [
      {
        scope: 'approval-1:1:0',
        results: [
          makeResult('1001', Level.FORBIDDEN),
          makeResult('1002', Level.SAFE),
        ],
      },
    ];
    const initial = evaluateTerminalSecurityGroups({
      groups,
      acknowledgedKeys: [],
      mode: 'transaction',
    });
    expect(initial.blocked).toBe(true);
    expect(initial.hasForbidden).toBe(true);
    expect(initial.securityLevel).toBe(Level.FORBIDDEN);
    expect(initial.unacknowledgedIgnorableKeys).toEqual([]);
    const forbiddenFinding = initial.findings.find((f) => f.id === '1001')!;
    expect(forbiddenFinding.ignorable).toBe(false);

    // Even if a caller injects the FORBIDDEN key into acknowledgedKeys, it stays blocked.
    const forced = evaluateTerminalSecurityGroups({
      groups,
      acknowledgedKeys: [forbiddenFinding.key],
      mode: 'transaction',
    });
    expect(forced.blocked).toBe(true);
    expect(forced.hasForbidden).toBe(true);
  });

  test('WARNING/DANGER block until acknowledged and stay scoped to approvalId', () => {
    const groups = [
      {
        scope: 'approval-1:1:0',
        results: [
          makeResult('1004', Level.WARNING),
          makeResult('1005', Level.DANGER),
        ],
      },
    ];
    const before = evaluateTerminalSecurityGroups({
      groups,
      acknowledgedKeys: [],
      mode: 'typedData',
    });
    expect(before.blocked).toBe(true);
    expect(before.securityLevel).toBe(Level.DANGER);
    expect(before.unacknowledgedIgnorableKeys).toHaveLength(2);

    // Acknowledging under a different approval scope has no effect.
    const wrongScope = evaluateTerminalSecurityGroups({
      groups,
      acknowledgedKeys: ['"approval-2:1:0":1004', '"approval-2:1:0":1005'],
      mode: 'typedData',
    });
    expect(wrongScope.blocked).toBe(true);

    const after = evaluateTerminalSecurityGroups({
      groups,
      acknowledgedKeys: [...before.unacknowledgedIgnorableKeys],
      mode: 'typedData',
    });
    expect(after.blocked).toBe(false);
    expect(after.unacknowledgedIgnorableKeys).toEqual([]);
  });

  test('SAFE relaxes ordinary WARNING/DANGER in the same action but preserves trueDanger transaction rules', () => {
    const relaxed = evaluateTerminalSecurityGroups({
      groups: [
        {
          scope: 'approval-1:1:0',
          results: [
            makeResult('1004', Level.WARNING),
            makeResult('1002', Level.SAFE),
          ],
        },
      ],
      acknowledgedKeys: [],
      mode: 'transaction',
    });
    expect(relaxed.blocked).toBe(false);
    expect(relaxed.findings.find((f) => f.id === '1004')?.relaxedBySafe).toBe(
      true
    );

    const trueDanger = evaluateTerminalSecurityGroups({
      groups: [
        {
          scope: 'approval-1:1:0',
          results: [
            makeResult('1016', Level.DANGER),
            makeResult('1002', Level.SAFE),
          ],
        },
      ],
      acknowledgedKeys: [],
      mode: 'transaction',
    });
    expect(trueDanger.blocked).toBe(true);
    expect(
      trueDanger.findings.find((f) => f.id === '1016')?.relaxedBySafe
    ).toBe(false);
    expect(trueDanger.unacknowledgedIgnorableKeys).toHaveLength(1);
  });
});
