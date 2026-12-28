import { useTerminalGasPayment } from './useTerminalGasPayment';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Tooltip } from 'antd';
import { useTranslation } from 'react-i18next';
import type { GasLevel } from '@rabby-wallet/rabby-api/dist/types';
import type {
  TerminalGasOverride,
  TerminalGasQuote,
  TerminalSigningRequestView,
} from '@/background/service/terminalSigning';
import {
  DEFAULT_GAS_LIMIT_BUFFER,
  DEFAULT_GAS_LIMIT_RATIO,
  SAFE_GAS_LIMIT_BUFFER,
  SAFE_GAS_LIMIT_RATIO,
} from '@/constant';
import { TX_GAS_LIMIT_CHAIN_MAPPING } from '@/constant/txGasLimit';
import type { Chain } from '@/types/chain';
import { findChainByID, getEthChain } from '@/utils/chain';
import {
  getHyperEvmGasLimit,
  HYPER_EVM_SMALL_BLOCK_GAS_LIMIT,
  isHyperEvmChain,
} from '@/utils/hyperEvm';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';
import { AskHint } from '../../../feedback/AskHint';
import type { TerminalPreExecGas } from './actions/useParsedSigningAction';

type GasLevelKey = 'slow' | 'normal' | 'fast' | 'custom';

// Keep fee preferences local to this terminal. Payment consent is never cached.
const preferredLevels = new Map<
  number,
  {
    level: GasLevelKey;
    custom?: { price: string; priority: string; until: number };
  }
>();
const quoteErrors: Record<NonNullable<TerminalGasQuote['reason']>, string> = {
  network: 'Network configuration unavailable',
  transaction:
    'Could not prepare the transaction. Check the network and Gas Limit.',
  session: 'Gas Account or network changed. Refresh the quote.',
  service: 'Gas Account request failed. Try again.',
  ineligible: 'Gas Account cannot pay for this transaction.',
  invalidQuote: 'Gas Account returned incomplete fee details.',
  connection: 'Could not reach the wallet. Reload the terminal.',
};
const GWEI = 1_000_000_000n;
const MIN_GAS_LIMIT = 21_000n;
const MAX_GAS_LIMIT = 30_000_000n;
const FALLBACK_GAS_ESTIMATE = 120_000n;

const LEVEL_FALLBACK_LABELS: Readonly<Record<GasLevelKey, string>> = {
  slow: 'Slow',
  normal: 'Normal',
  fast: 'Fast',
  custom: 'Custom',
};

function parseBigIntSafe(value?: string): bigint | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === '0x' || trimmed === '0X') return undefined;
  try {
    return BigInt(trimmed);
  } catch {
    return undefined;
  }
}

function parsePositiveGasNumber(value?: number): bigint | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return BigInt(Math.ceil(value));
}

function scaleGasBigInt(base: bigint, ratio: number): bigint {
  if (!Number.isFinite(ratio) || ratio <= 0) return base;
  if (ratio === 1) return base;
  if (ratio === 1.5) return (base * 3n) / 2n;
  if (ratio === 2) return base * 2n;
  return BigInt(Math.floor(Number(base) * ratio));
}

function minBigInt(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

export interface ComputeTerminalGasLimitInput {
  readonly chain: Pick<Chain, 'id' | 'enum'>;
  readonly baseEstimate: bigint;
  readonly explicitGas?: bigint;
  readonly blockGasLimit?: bigint;
  readonly hyperEvmGasLimit?: bigint;
  readonly preExecGasRatio?: number;
  readonly nativeBalanceWei?: bigint;
  readonly txValueWei?: bigint;
  readonly gasPriceWei?: bigint;
  readonly isNativeTransfer?: boolean;
  readonly baseFromExplicitGas?: boolean;
}

/**
 * Aligns Terminal gas limit calculation with Popup `calcGasLimit`:
 * applies chain-specific gas ratios, balance-aware ratio relaxation,
 * latest-block gas buffer, per-chain single-tx caps (`TX_GAS_LIMIT_CHAIN_MAPPING`),
 * and HyperEVM small/big-block caps while rejecting unmineable dApp `tx.gas`.
 */
export function computeTerminalGasLimit({
  chain,
  baseEstimate,
  explicitGas,
  blockGasLimit,
  hyperEvmGasLimit,
  preExecGasRatio,
  nativeBalanceWei,
  txValueWei = 0n,
  gasPriceWei,
  isNativeTransfer = false,
  baseFromExplicitGas = false,
}: ComputeTerminalGasLimitInput): { gasLimit: bigint; maxGasLimit: bigint } {
  const chainRatioMap = (SAFE_GAS_LIMIT_RATIO ?? {}) as Record<string, number>;
  const chainBufferMap = (SAFE_GAS_LIMIT_BUFFER ?? {}) as Record<
    string,
    number
  >;
  const defaultRatio =
    typeof DEFAULT_GAS_LIMIT_RATIO === 'number' && DEFAULT_GAS_LIMIT_RATIO > 0
      ? DEFAULT_GAS_LIMIT_RATIO
      : 1.5;
  const defaultBuffer =
    typeof DEFAULT_GAS_LIMIT_BUFFER === 'number' && DEFAULT_GAS_LIMIT_BUFFER > 0
      ? DEFAULT_GAS_LIMIT_BUFFER
      : 0.95;
  let ratio = chainRatioMap[String(chain.id)] || defaultRatio;

  if (
    !baseFromExplicitGas &&
    nativeBalanceWei !== undefined &&
    gasPriceWei !== undefined &&
    gasPriceWei > 0n &&
    typeof preExecGasRatio === 'number' &&
    Number.isFinite(preExecGasRatio) &&
    preExecGasRatio > 0
  ) {
    const needed =
      scaleGasBigInt(baseEstimate, ratio) * gasPriceWei + txValueWei;
    if (needed > nativeBalanceWei) {
      ratio = isNativeTransfer && !(preExecGasRatio >= 1) ? 1 : preExecGasRatio;
    }
  }

  const skipRatio =
    baseFromExplicitGas || (isNativeTransfer && baseEstimate <= MIN_GAS_LIMIT);
  let recommended = skipRatio
    ? baseEstimate
    : scaleGasBigInt(baseEstimate, ratio);

  if (blockGasLimit !== undefined && blockGasLimit > 0n) {
    const blockGasRatio = chainBufferMap[String(chain.id)] || 1;
    const blockThreshold = scaleGasBigInt(blockGasLimit, blockGasRatio);
    if (recommended > blockThreshold) {
      const buffer = chainBufferMap[String(chain.id)] || defaultBuffer;
      recommended = scaleGasBigInt(blockGasLimit, buffer);
    }
  }

  const mappedSingleTxCap = TX_GAS_LIMIT_CHAIN_MAPPING[chain.enum];
  const singleTxGasLimit =
    hyperEvmGasLimit ??
    (mappedSingleTxCap ? BigInt(mappedSingleTxCap) : MAX_GAS_LIMIT);
  const maxGasLimit =
    minBigInt(MAX_GAS_LIMIT, singleTxGasLimit) < MIN_GAS_LIMIT
      ? MIN_GAS_LIMIT
      : minBigInt(MAX_GAS_LIMIT, singleTxGasLimit);

  if (recommended > maxGasLimit) {
    recommended = maxGasLimit;
  }

  const dappCap =
    blockGasLimit !== undefined && blockGasLimit > 0n
      ? minBigInt(blockGasLimit, maxGasLimit)
      : maxGasLimit;
  const usableExplicitGas =
    explicitGas !== undefined &&
    explicitGas >= MIN_GAS_LIMIT &&
    explicitGas <= dappCap
      ? explicitGas
      : undefined;

  let finalGas =
    usableExplicitGas !== undefined && usableExplicitGas > recommended
      ? usableExplicitGas
      : recommended;

  if (finalGas < MIN_GAS_LIMIT) finalGas = MIN_GAS_LIMIT;
  if (finalGas > maxGasLimit) finalGas = maxGasLimit;

  return {
    gasLimit: finalGas,
    maxGasLimit,
  };
}

function weiToGweiString(wei: bigint): string {
  const whole = wei / GWEI;
  const frac = wei % GWEI;
  if (frac === 0n) return whole.toString();
  const padded = frac
    .toString()
    .padStart(9, '0')
    .slice(0, 9)
    .replace(/0+$/, '');
  return padded ? `${whole}.${padded}` : whole.toString();
}

function gweiStringToWei(input: string): bigint | undefined {
  const trimmed = input.trim();
  if (!/^\d+(?:\.\d{0,9})?$/.test(trimmed)) return undefined;
  const [whole, frac = ''] = trimmed.split('.');
  const fracPadded = frac.padEnd(9, '0').slice(0, 9);
  return BigInt(whole) * GWEI + BigInt(fracPadded);
}

function formatEthCost(wei: bigint): string {
  const eth = Number(wei) / 1e18;
  if (!Number.isFinite(eth) || eth <= 0) return '0';
  if (eth < 0.000001) return '<0.000001';
  if (eth < 0.01) return eth.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return eth.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

function formatUsdCost(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.00';
  if (usd < 0.01) return '<$0.01';
  return `$${usd.toFixed(2)}`;
}

function formatGweiLabel(wei: bigint): string {
  const gwei = Number(wei) / 1e9;
  if (!Number.isFinite(gwei) || gwei <= 0) return '0 Gwei';
  if (gwei < 0.01) return '<0.01 Gwei';
  if (gwei < 1) return `${gwei.toFixed(2)} Gwei`;
  return `${Number(gwei.toFixed(2))} Gwei`;
}

export interface TerminalGasState {
  readonly paymentState: ReturnType<typeof useTerminalGasPayment>;
  readonly chainName: string;
  readonly rememberLevel: () => void;
  readonly setEditing: (value: boolean) => void;
  readonly chainId: number;
  readonly loading: boolean;
  readonly loadFailed: boolean;
  readonly supports1559: boolean;
  readonly nativeSymbol: string;
  readonly nativePriceUsd?: number;
  readonly nativeBalanceWei?: bigint;
  readonly txValueWei: bigint;
  readonly estimatedGasUsed: bigint;
  readonly maxGasLimit: bigint;
  readonly simulationFailed: boolean;
  readonly gasLevels: readonly GasLevel[];
  readonly selectedLevel: GasLevelKey;
  readonly customGwei: string;
  readonly customPriorityGwei: string;
  readonly customGasLimit: string;
  readonly gasOverride?: TerminalGasOverride;
  readonly valid: boolean;
  readonly error?: string;
  readonly estimatedCostWei?: bigint;
  readonly maxCostWei?: bigint;
  readonly selectPreset: (level: GasLevelKey) => void;
  readonly setCustomGwei: (value: string) => void;
  readonly setCustomPriorityGwei: (value: string) => void;
  readonly setCustomGasLimit: (value: string) => void;
}

export function useTerminalGasState(
  request: TerminalSigningRequestView,
  enabled: boolean,
  preExecGas?: TerminalPreExecGas
): TerminalGasState {
  const wallet = useWallet();

  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [loadFailed, setLoadFailed] = useState(false);
  const [supports1559, setSupports1559] = useState(true);
  const [nativeSymbol, setNativeSymbol] = useState('ETH');
  const [nativePriceUsd, setNativePriceUsd] = useState<number>();
  const [nativeBalanceWei, setNativeBalanceWei] = useState<bigint>();
  const [txValueWei, setTxValueWei] = useState<bigint>(0n);
  const [estimatedGasUsed, setEstimatedGasUsed] = useState<bigint>(
    FALLBACK_GAS_ESTIMATE
  );
  const [maxGasLimit, setMaxGasLimit] = useState<bigint>(MAX_GAS_LIMIT);
  const [simulationFailed, setSimulationFailed] = useState(false);
  const [gasLevels, setGasLevels] = useState<GasLevel[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<GasLevelKey>('normal');
  const [customGwei, setCustomGwei] = useState('');
  const [customPriorityGwei, setCustomPriorityGwei] = useState('');
  const [customGasLimit, setCustomGasLimit] = useState('');

  const preExecGasRef = useRef<TerminalPreExecGas | undefined>(preExecGas);
  preExecGasRef.current = preExecGas;

  useEffect(() => {
    if (preExecGas?.preExecSuccess === false) {
      setSimulationFailed(true);
    }
  }, [preExecGas?.preExecSuccess]);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      setLoadFailed(false);
      setSimulationFailed(false);
      setMaxGasLimit(MAX_GAS_LIMIT);
      setGasLevels([]);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    setSimulationFailed(preExecGasRef.current?.preExecSuccess === false);
    setSelectedLevel('normal');
    setGasLevels([]);

    const load = async () => {
      try {
        if (typeof wallet.getTerminalSigningDisplayPayload !== 'function') {
          if (active) setLoading(false);
          return;
        }
        const display = await wallet.getTerminalSigningDisplayPayload(
          request.requestId
        );
        if (!active || display?.kind !== 'eth_sendTransaction') {
          if (active) setLoading(false);
          return;
        }

        const chain = findChainByID(request.chainId) || getEthChain();
        const is1559 =
          Boolean(chain?.eip?.['1559']) &&
          request.hardwareDevice?.keyringType !== 'imKey Hardware';
        const parsedValueWei = parseBigIntSafe(display.tx.value) ?? 0n;
        const explicitGas = parseBigIntSafe(display.tx.gas);
        const isNativeTransfer =
          !display.tx.data ||
          display.tx.data === '0x' ||
          display.tx.data === '0X';
        if (active) {
          setSupports1559(is1559);
          setNativeSymbol(chain?.nativeTokenSymbol || 'ETH');
          setTxValueWei(parsedValueWei);
        }

        const baseTx = {
          chainId: request.chainId,
          from: display.tx.from,
          to: display.tx.to || '',
          value: display.tx.value || '0x0',
          data: display.tx.data || '0x',
        };
        const apiProvider = chain.isTestnet
          ? (wallet.fakeTestnetOpenapi as any)
          : wallet.openapi;

        const rpcEstimate = async (): Promise<bigint | undefined> => {
          const mappedCap = TX_GAS_LIMIT_CHAIN_MAPPING[chain.enum];
          const prelimCap = isHyperEvmChain(chain.id)
            ? BigInt(HYPER_EVM_SMALL_BLOCK_GAS_LIMIT)
            : mappedCap
            ? BigInt(mappedCap)
            : MAX_GAS_LIMIT;
          if (
            explicitGas !== undefined &&
            explicitGas >= MIN_GAS_LIMIT &&
            explicitGas <= prelimCap
          ) {
            return explicitGas;
          }
          if (typeof wallet.requestETHRpc !== 'function' || !chain?.serverId) {
            return undefined;
          }
          try {
            const est = await wallet.requestETHRpc(
              {
                method: 'eth_estimateGas',
                // JSON-RPC quantities are hex strings. gasMarketV2 uses a numeric chainId.
                params: [
                  {
                    ...baseTx,
                    chainId: '0x' + request.chainId.toString(16),
                    value: '0x' + BigInt(baseTx.value).toString(16),
                  },
                ],
              },
              chain.serverId
            );
            const parsed =
              typeof est === 'string' ? parseBigIntSafe(est) : undefined;
            if (parsed && parsed > 0n) return parsed;
          } catch {
            // Fall through to preExecTx / historyGasUsed fallback.
          }
          return undefined;
        };

        const loadLatestBlockGasLimit = async (): Promise<
          bigint | undefined
        > => {
          if (
            isHyperEvmChain(chain.id) ||
            typeof wallet.requestETHRpc !== 'function' ||
            !chain?.serverId
          ) {
            return undefined;
          }
          try {
            const rawBlock = await wallet.requestETHRpc(
              {
                method: 'eth_getBlockByNumber',
                params: ['latest', false],
              },
              chain.serverId
            );
            if (
              rawBlock &&
              typeof rawBlock === 'object' &&
              typeof (rawBlock as { gasLimit?: unknown }).gasLimit === 'string'
            ) {
              const parsed = parseBigIntSafe(
                (rawBlock as { gasLimit: string }).gasLimit
              );
              if (parsed && parsed > 0n) return parsed;
            }
          } catch {
            // Optional block gas cap.
          }
          return undefined;
        };

        const loadLevels = async (): Promise<GasLevel[]> => {
          if (typeof wallet.gasMarketV2 === 'function' && chain) {
            try {
              const list = await wallet.gasMarketV2({
                chain,
                tx: baseTx as any,
              });
              if (Array.isArray(list) && list.length > 0) return list;
            } catch {
              // Fall back to direct eth_gasPrice below.
            }
          }
          if (typeof wallet.requestETHRpc === 'function' && chain?.serverId) {
            try {
              const rawPrice = await wallet.requestETHRpc(
                { method: 'eth_gasPrice', params: [] },
                chain.serverId
              );
              const priceWei =
                typeof rawPrice === 'string'
                  ? parseBigIntSafe(rawPrice)
                  : undefined;
              if (priceWei && priceWei > 0n) {
                const priceNum = Number(priceWei);
                return [
                  {
                    level: 'slow',
                    price: Math.max(1, Math.floor(priceNum * 0.9)),
                    front_tx_count: 0,
                    estimated_seconds: 30,
                    base_fee: priceNum,
                    priority_price: null,
                  },
                  {
                    level: 'normal',
                    price: priceNum,
                    front_tx_count: 0,
                    estimated_seconds: 15,
                    base_fee: priceNum,
                    priority_price: null,
                  },
                  {
                    level: 'fast',
                    price: Math.ceil(priceNum * 1.2),
                    front_tx_count: 0,
                    estimated_seconds: 6,
                    base_fee: priceNum,
                    priority_price: null,
                  },
                ];
              }
            } catch {
              // Handled as loadFailed below.
            }
          }
          return [];
        };

        const loadNativeTokenPrice = async (): Promise<number | undefined> => {
          if (
            typeof wallet.openapi?.getToken !== 'function' ||
            !chain?.serverId ||
            !chain?.nativeTokenAddress
          ) {
            return undefined;
          }
          try {
            const token = await wallet.openapi.getToken(
              request.accountRef,
              chain.serverId,
              chain.nativeTokenAddress
            );
            return typeof token?.price === 'number' && token.price > 0
              ? token.price
              : undefined;
          } catch {
            return undefined;
          }
        };

        const loadBalance = async (): Promise<bigint | undefined> => {
          if (typeof wallet.requestETHRpc !== 'function' || !chain?.serverId) {
            return undefined;
          }
          try {
            const rawBal = await wallet.requestETHRpc(
              {
                method: 'eth_getBalance',
                params: [request.accountRef, 'latest'],
              },
              chain.serverId
            );
            return typeof rawBal === 'string'
              ? parseBigIntSafe(rawBal)
              : undefined;
          } catch {
            return undefined;
          }
        };

        const [
          estFromRpc,
          levels,
          usdPrice,
          balance,
          blockGasLimit,
        ] = await Promise.all([
          rpcEstimate(),
          loadLevels(),
          loadNativeTokenPrice(),
          loadBalance(),
          loadLatestBlockGasLimit(),
        ]);
        if (!active) return;

        const currentPreExec = preExecGasRef.current;
        let est = estFromRpc;
        let resolvedPreExecRatio = currentPreExec?.gasRatio;
        let resolvedSimulationFailed = currentPreExec?.preExecSuccess === false;

        if (est === undefined && currentPreExec) {
          const fromParsedPreExec =
            currentPreExec.gasSuccess !== false
              ? parsePositiveGasNumber(currentPreExec.gasLimit) ??
                parsePositiveGasNumber(currentPreExec.gasUsed)
              : parsePositiveGasNumber(currentPreExec.gasUsed);
          if (fromParsedPreExec !== undefined) {
            est = fromParsedPreExec;
          }
        }

        if (est === undefined && typeof apiProvider?.preExecTx === 'function') {
          try {
            const preExec = await apiProvider.preExecTx({
              tx: {
                ...baseTx,
                value: '0x' + parsedValueWei.toString(16),
                nonce: display.tx.nonce || '0x0',
                gas: '',
              },
              origin: request.origin,
              address: request.accountRef,
              updateNonce: !display.tx.nonce,
              pending_tx_list: [],
            });
            if (!active) return;
            if (preExec?.pre_exec?.success === false) {
              resolvedSimulationFailed = true;
            }
            if (typeof preExec?.gas?.gas_ratio === 'number') {
              resolvedPreExecRatio = preExec.gas.gas_ratio;
            }
            const preExecEstimate = preExec?.gas?.success
              ? parsePositiveGasNumber(preExec.gas.gas_limit) ??
                parsePositiveGasNumber(preExec.gas.gas_used)
              : parsePositiveGasNumber(preExec?.gas?.gas_used);
            if (preExecEstimate !== undefined) {
              est = preExecEstimate;
            }
          } catch {
            // Continue to historyGasUsed fallback.
          }
        }

        if (
          est === undefined &&
          typeof wallet.openapi?.historyGasUsed === 'function'
        ) {
          try {
            const historyRes = await wallet.openapi.historyGasUsed({
              tx: {
                ...baseTx,
                value: '0x' + parsedValueWei.toString(16),
                nonce: display.tx.nonce || '0x0',
                gas: '0x0',
              },
              user_addr: request.accountRef,
            });
            if (!active) return;
            const historyEst = parsePositiveGasNumber(historyRes?.gas_used);
            if (historyEst !== undefined) {
              est = historyEst;
            }
          } catch {
            // Handled below.
          }
        }

        if (!active) return;

        if (
          est === undefined &&
          request.executionMode === 'live' &&
          request.scope === 'external'
        ) {
          setLoadFailed(true);
          return;
        }

        const usableLevels = levels.filter(
          (g) =>
            (g.level === 'slow' ||
              g.level === 'normal' ||
              g.level === 'fast') &&
            typeof g.price === 'number' &&
            g.price > 0
        );
        const preference =
          request.scope === 'external' && request.executionMode === 'live'
            ? preferredLevels.get(request.chainId)
            : undefined;
        const initialLevel =
          usableLevels.find((g) => g.level === preference?.level) ??
          usableLevels.find((g) => g.level === 'normal') ??
          usableLevels[0];
        const initialPriceWei = initialLevel
          ? BigInt(Math.max(1, Math.round(initialLevel.price)))
          : undefined;

        const baseEstimate = est ?? FALLBACK_GAS_ESTIMATE;
        let hyperEvmGasLimit: bigint | undefined;
        if (isHyperEvmChain(chain.id)) {
          const smallCap = BigInt(HYPER_EVM_SMALL_BLOCK_GAS_LIMIT);
          hyperEvmGasLimit = smallCap;
          const chainRatioMap = (SAFE_GAS_LIMIT_RATIO ?? {}) as Record<
            string,
            number
          >;
          const defaultRatio =
            typeof DEFAULT_GAS_LIMIT_RATIO === 'number' &&
            DEFAULT_GAS_LIMIT_RATIO > 0
              ? DEFAULT_GAS_LIMIT_RATIO
              : 1.5;
          const tentative = scaleGasBigInt(
            baseEstimate,
            chainRatioMap[String(chain.id)] || defaultRatio
          );
          if (
            tentative > smallCap ||
            (explicitGas !== undefined && explicitGas > smallCap)
          ) {
            try {
              const queried = await getHyperEvmGasLimit({
                wallet: wallet as any,
                chain,
                from: display.tx.from,
              });
              if (!active) return;
              if (typeof queried === 'number' && queried > 0) {
                hyperEvmGasLimit = BigInt(queried);
              }
            } catch {
              // Keep safe small-block cap on RPC error.
            }
          }
        }

        const baseFromExplicitGas =
          explicitGas !== undefined &&
          estFromRpc === explicitGas &&
          explicitGas >= MIN_GAS_LIMIT;
        const {
          gasLimit: clampedLimit,
          maxGasLimit: chainMaxGasLimit,
        } = computeTerminalGasLimit({
          chain,
          baseEstimate,
          explicitGas,
          blockGasLimit,
          hyperEvmGasLimit,
          preExecGasRatio: resolvedPreExecRatio,
          nativeBalanceWei: balance,
          txValueWei: parsedValueWei,
          gasPriceWei: initialPriceWei,
          isNativeTransfer,
          baseFromExplicitGas,
        });

        setEstimatedGasUsed(baseEstimate);
        setMaxGasLimit(chainMaxGasLimit);
        setSimulationFailed(resolvedSimulationFailed);
        setCustomGasLimit(clampedLimit.toString());
        setNativePriceUsd(usdPrice);
        setNativeBalanceWei(balance);

        if (usableLevels.length === 0) {
          setLoadFailed(true);
        } else {
          setGasLevels(usableLevels);
          const normal = initialLevel ?? usableLevels[0];
          const normalWei = BigInt(Math.max(1, Math.round(normal.price)));
          const priorityWei =
            typeof normal.priority_price === 'number' &&
            normal.priority_price >= 0
              ? BigInt(Math.round(normal.priority_price))
              : normalWei;
          if (preference?.custom && preference.custom.until > Date.now()) {
            setSelectedLevel('custom');
            setCustomGwei(preference.custom.price);
            setCustomPriorityGwei(preference.custom.priority);
            return;
          }
          setSelectedLevel(normal.level as GasLevelKey);
          setCustomGwei(weiToGweiString(normalWei));
          setCustomPriorityGwei(
            weiToGweiString(priorityWei > normalWei ? normalWei : priorityWei)
          );
        }
      } catch {
        if (active) setLoadFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [
    enabled,
    wallet,
    request.requestId,
    request.accountRef,
    request.chainId,
    request.origin,
    request.scope,
    request.executionMode,
    request.hardwareDevice?.keyringType,
    request.activeApproval?.approvalId,
  ]);

  const computed = useMemo<{
    gasOverride?: TerminalGasOverride;
    valid: boolean;
    error?: string;
    estimatedCostWei?: bigint;
    maxCostWei?: bigint;
    displayPriceWei?: bigint;
  }>(() => {
    if (loading || loadFailed || gasLevels.length === 0) {
      return { gasOverride: undefined, valid: true };
    }

    const gasLimitBig = parseBigIntSafe(customGasLimit);
    if (
      gasLimitBig === undefined ||
      gasLimitBig < MIN_GAS_LIMIT ||
      gasLimitBig > maxGasLimit
    ) {
      return {
        gasOverride: undefined,
        valid: false,
        error: `Gas limit must be between ${MIN_GAS_LIMIT.toLocaleString()} and ${maxGasLimit.toLocaleString()}`,
      };
    }

    let priceWei: bigint | undefined;
    let priorityWei: bigint | undefined;

    if (selectedLevel === 'custom') {
      priceWei = gweiStringToWei(customGwei);
      if (priceWei === undefined || priceWei <= 0n) {
        return {
          gasOverride: undefined,
          valid: false,
          error: 'Enter a positive gas price in Gwei',
        };
      }
      if (supports1559) {
        priorityWei = customPriorityGwei.trim()
          ? gweiStringToWei(customPriorityGwei)
          : priceWei;
        if (priorityWei === undefined || priorityWei < 0n) {
          return {
            gasOverride: undefined,
            valid: false,
            error: 'Enter a valid priority fee in Gwei',
          };
        }
        if (priorityWei > priceWei) {
          return {
            gasOverride: undefined,
            valid: false,
            error: 'Max priority fee cannot exceed max fee',
          };
        }
      }
    } else {
      const levelObj =
        gasLevels.find((g) => g.level === selectedLevel) ?? gasLevels[0];
      if (!levelObj) return { gasOverride: undefined, valid: true };
      priceWei = BigInt(Math.max(1, Math.round(levelObj.price)));
      if (supports1559) {
        const rawPrio =
          typeof levelObj.priority_price === 'number' &&
          levelObj.priority_price >= 0
            ? BigInt(Math.round(levelObj.priority_price))
            : priceWei;
        priorityWei = rawPrio > priceWei ? priceWei : rawPrio;
      }
    }

    const gasLimitHex = `0x${gasLimitBig.toString(16)}`;
    const priceHex = `0x${priceWei.toString(16)}`;
    const gasOverride: TerminalGasOverride = supports1559
      ? {
          gasLimit: gasLimitHex,
          maxFeePerGas: priceHex,
          maxPriorityFeePerGas: `0x${(priorityWei ?? priceWei).toString(16)}`,
        }
      : {
          gasLimit: gasLimitHex,
          gasPrice: priceHex,
        };

    const estUsed =
      estimatedGasUsed <= gasLimitBig ? estimatedGasUsed : gasLimitBig;
    return {
      gasOverride,
      valid: true,
      estimatedCostWei: estUsed * priceWei,
      maxCostWei: gasLimitBig * priceWei,
      displayPriceWei: priceWei,
    };
  }, [
    loading,
    loadFailed,
    gasLevels,
    selectedLevel,
    customGwei,
    customPriorityGwei,
    customGasLimit,
    supports1559,
    estimatedGasUsed,
    maxGasLimit,
  ]);

  const selectPreset = (level: GasLevelKey) => {
    setSelectedLevel(level);
    if (level !== 'custom') {
      const found = gasLevels.find((g) => g.level === level);
      if (found) {
        const pWei = BigInt(Math.max(1, Math.round(found.price)));
        const prioWei =
          typeof found.priority_price === 'number' && found.priority_price >= 0
            ? BigInt(Math.round(found.priority_price))
            : pWei;
        setCustomGwei(weiToGweiString(pWei));
        setCustomPriorityGwei(weiToGweiString(prioWei > pWei ? pWei : prioWei));
      }
    }
  };

  const short =
    nativeBalanceWei !== undefined &&
    computed.maxCostWei !== undefined &&
    nativeBalanceWei < txValueWei + computed.maxCostWei;
  const paymentState = useTerminalGasPayment(
    request,
    enabled,
    computed.gasOverride,
    short
  );
  const used = paymentState.quote?.gasUsed;
  const limit = parseBigIntSafe(customGasLimit);
  const measured =
    used &&
    Number.isSafeInteger(used) &&
    used > 0 &&
    limit &&
    BigInt(used) <= limit
      ? BigInt(used)
      : undefined;
  return {
    chainId: request.chainId,
    setEditing,
    rememberLevel: () => {
      if (!paymentState.available || !computed.valid) return;
      const level =
        selectedLevel === 'custom'
          ? preferredLevels.get(request.chainId)?.level ?? 'normal'
          : selectedLevel;
      preferredLevels.set(request.chainId, {
        level,
        custom:
          selectedLevel === 'custom'
            ? {
                price: customGwei,
                priority: customPriorityGwei,
                until: Date.now() + 3600000,
              }
            : undefined,
      });
    },
    paymentState,
    chainName: findChainByID(request.chainId)?.name || nativeSymbol,
    loading,
    loadFailed,
    supports1559,
    nativeSymbol,
    nativePriceUsd,
    nativeBalanceWei,
    txValueWei,
    estimatedGasUsed: measured ?? estimatedGasUsed,
    maxGasLimit,
    simulationFailed,
    gasLevels,
    selectedLevel,
    customGwei,
    customPriorityGwei,
    customGasLimit,
    gasOverride: enabled ? computed.gasOverride : undefined,
    valid:
      !enabled ||
      (!editing &&
        computed.valid &&
        (!paymentState.available ||
          (!!computed.gasOverride &&
            paymentState.valid &&
            (nativeBalanceWei === undefined ||
              nativeBalanceWei >= txValueWei)))),
    error: computed.error,
    estimatedCostWei:
      measured && computed.displayPriceWei
        ? measured * computed.displayPriceWei
        : computed.estimatedCostWei,
    maxCostWei: computed.maxCostWei,
    selectPreset,
    setCustomGwei,
    setCustomPriorityGwei,
    setCustomGasLimit,
  };
}

export interface TerminalGasSelectorProps {
  state: TerminalGasState;
  disabled?: boolean;
}

export const TerminalGasSelector: React.FC<TerminalGasSelectorProps> = ({
  state,
  disabled = false,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{
    level: GasLevelKey;
    price: string;
    priority: string;
    limit: string;
  }>();
  const closeEditor = () => {
    if (draft) {
      state.selectPreset(draft.level);
      state.setCustomGwei(draft.price);
      state.setCustomPriorityGwei(draft.priority);
      state.setCustomGasLimit(draft.limit);
    }
    state.setEditing(false);
    setDraft(undefined);
    setOpen(false);
  };
  const wallet = useWallet();
  const [median, setMedian] = useState<bigint>();
  useEffect(() => {
    const chain = findChainByID(state.chainId);
    if (!open || !chain || typeof wallet.openapi?.gasPriceStats !== 'function')
      return;
    let active = true;
    void wallet.openapi
      .gasPriceStats(chain.serverId)
      .then(({ median }) => {
        if (active && Number.isFinite(median) && median >= 0)
          setMedian(BigInt(Math.round(median)));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [wallet, state.chainId, open]);

  const {
    loading,
    loadFailed,
    supports1559,
    nativeSymbol,
    nativePriceUsd,
    nativeBalanceWei,
    txValueWei,
    estimatedGasUsed,
    gasLevels,
    selectedLevel,
    customGwei,
    customPriorityGwei,
    customGasLimit,
    error,
    estimatedCostWei,
    maxCostWei,
    selectPreset,
    setCustomGwei,
    setCustomPriorityGwei,
    setCustomGasLimit,
  } = state;

  const levelLabel = (level: GasLevelKey) => {
    const key = `page.sendToken.GasSelector.level.${level}`;
    const translated = t(key);
    return translated && translated !== key
      ? translated
      : LEVEL_FALLBACK_LABELS[level];
  };

  const {
    method,
    select,
    available,
    pending,
    quote,
    retry,
  } = state.paymentState;
  const account = method === 'gasAccount';
  const free = method === 'gasless';
  const insufficientGas =
    !account &&
    !free &&
    nativeBalanceWei !== undefined &&
    maxCostWei !== undefined &&
    nativeBalanceWei < maxCostWei + txValueWei;

  if (!loading && (loadFailed || gasLevels.length === 0)) {
    return available ? (
      <p role="alert" className="text-term-caption-1 text-term-red-default">
        Gas estimate unavailable. Reload to retry.
        <AskHint question="gasEstimateFailed" />
      </p>
    ) : null;
  }

  const estimatedUsd =
    nativePriceUsd !== undefined && estimatedCostWei !== undefined
      ? (Number(estimatedCostWei) / 1e18) * nativePriceUsd
      : undefined;

  const gasAccountTotalUsd =
    quote?.estimate !== undefined
      ? formatUsdCost(quote.estimate + (quote.overhead ?? 0))
      : undefined;
  const isSummaryNotEnough = account
    ? quote?.status === 'insufficient'
    : insufficientGas;

  return (
    <div data-testid="terminal-gas-selector" className="flex flex-col gap-8">
      <div className="flex items-center justify-between gap-8">
        <div className="flex min-w-0 items-center gap-8">
          <div className="flex shrink-0 items-center gap-2 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input p-2">
            {(['native', 'gasAccount'] as const).map((m) => {
              if (m === 'gasAccount' && !available) return null;
              const label =
                m === 'native'
                  ? t('page.signTx.nativeTokenForGas', {
                      tokenName: nativeSymbol,
                      chainName: state.chainName,
                    })
                  : t('page.signTx.gasAccountForGas');
              const selected = m === 'gasAccount' ? account : !account;
              return (
                <button
                  key={m}
                  type="button"
                  title={label}
                  aria-label={label}
                  data-method={m}
                  aria-pressed={selected}
                  disabled={disabled || loading || !available}
                  onClick={() => select(m)}
                  className={cn(
                    'flex h-[24px] w-[26px] cursor-pointer items-center justify-center rounded-[5px] transition-colors disabled:cursor-not-allowed',
                    selected
                      ? 'bg-term-brand-1 text-term-brand-default'
                      : 'text-term-text-foot hover:text-term-title-1'
                  )}
                >
                  {m === 'gasAccount' ? (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 20 20"
                      className="h-16 w-16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    >
                      <path d="M5 3h6l6 6v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM6 5.5h4M15 2.5l2.5 2.5" />
                      <path
                        fill="currentColor"
                        stroke="none"
                        d="M10 8q-5 7 0 7t0-7"
                      />
                    </svg>
                  ) : (
                    <svg
                      viewBox="0 0 16 16"
                      className="h-16 w-16 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 14V3.5A1.5 1.5 0 0 1 4.5 2h4A1.5 1.5 0 0 1 10 3.5V14" />
                      <path d="M2 14h9" />
                      <path d="M5 5h3v3H5z" />
                      <path d="M10 6h1.2a1.3 1.3 0 0 1 1.3 1.3v3.2a1 1 0 0 0 2 0V5.5L12.5 3.5" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
          {account ? (
            pending ? (
              <div className="h-[16px] w-[110px] rounded-[4px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse" />
            ) : (
              <div className="flex min-w-0 items-center gap-6">
                <div className="flex min-w-0 flex-wrap items-center gap-4">
                  <span
                    className={cn(
                      'text-term-body-16 font-bold leading-none',
                      isSummaryNotEnough
                        ? 'text-term-red-default'
                        : 'text-term-brand-default'
                    )}
                  >
                    {gasAccountTotalUsd ?? 'Gas Account'}
                  </span>
                  {gasAccountTotalUsd && (
                    <span className="truncate text-term-caption-2 font-normal leading-none text-term-text-foot">
                      ~{gasAccountTotalUsd.replace('$', '')} USD
                    </span>
                  )}
                  {quote?.max !== undefined && (
                    <Tooltip
                      placement="top"
                      title={
                        <div className="flex flex-col gap-2 text-term-caption-1">
                          <div>
                            {t('page.signTx.gasAccount.description') ||
                              'Pay gas with Gas Account'}
                          </div>
                          <div>
                            {t('page.signTx.gasAccount.estimatedGas') ||
                              'Estimated gas:'}{' '}
                            {formatUsdCost(quote.estimate ?? 0)}
                          </div>
                          <div>
                            {t('page.signTx.gasAccount.maxGas') || 'Max gas:'}{' '}
                            {formatUsdCost(quote.max)}
                          </div>
                          <div>
                            {t('page.signTx.gasAccount.gasCost') ||
                              'Gas Account fee:'}{' '}
                            {formatUsdCost(quote.overhead ?? 0)}
                          </div>
                        </div>
                      }
                    >
                      <span
                        aria-label="Gas Account details"
                        className="inline-flex h-12 w-12 shrink-0 cursor-default items-center justify-center text-term-text-foot hover:text-term-text-body"
                      >
                        <svg
                          viewBox="0 0 12 12"
                          className="h-12 w-12 block"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.1"
                          aria-hidden="true"
                        >
                          <circle cx="6" cy="6" r="5" />
                          <path d="M6 5.5v3" strokeLinecap="round" />
                          <circle
                            cx="6"
                            cy="3.7"
                            r="0.55"
                            fill="currentColor"
                            stroke="none"
                          />
                        </svg>
                      </span>
                    </Tooltip>
                  )}
                </div>
              </div>
            )
          ) : free ? (
            <span className="text-term-body-16 font-bold text-term-brand-default">
              Free Gas
            </span>
          ) : loading ? (
            <div className="h-[16px] w-[120px] rounded-[4px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse" />
          ) : (
            <div className="flex min-w-0 flex-wrap items-baseline gap-4">
              {estimatedUsd !== undefined && (
                <span
                  className={cn(
                    'text-term-body-16 font-bold',
                    isSummaryNotEnough
                      ? 'text-term-red-default'
                      : 'text-term-brand-default'
                  )}
                >
                  {formatUsdCost(estimatedUsd)}
                </span>
              )}
              {estimatedCostWei !== undefined && (
                <span className="truncate font-mono text-term-caption-2 text-term-text-foot">
                  ~{formatEthCost(estimatedCostWei)} {nativeSymbol}
                </span>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={disabled || loading}
          aria-expanded={open}
          onClick={() => (open ? closeEditor() : setOpen(true))}
          className="inline-flex shrink-0 cursor-pointer items-center gap-4 rounded-[100px] border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-4 text-term-caption-2 font-medium text-term-title-1 hover:border-term-brand-default disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span>{levelLabel(selectedLevel)}</span>
          <span
            aria-hidden="true"
            className={cn(
              'text-term-caption-1 text-term-text-foot transition-transform',
              open && 'rotate-180'
            )}
          >
            ▾
          </span>
        </button>
      </div>

      {available &&
        !loading &&
        account &&
        !pending &&
        quote?.status !== 'ready' && (
          <div className="flex flex-wrap items-center justify-between gap-4 text-term-caption-1 text-term-text-foot">
            {quote?.status === 'login' || quote?.status === 'insufficient' ? (
              <a
                href="#/more/gas-account"
                target="_blank"
                rel="noreferrer"
                className="text-term-brand-default hover:underline"
              >
                {quote.status === 'login'
                  ? 'Log in to Gas Account'
                  : 'Insufficient Gas Account balance · Top up'}
              </a>
            ) : (
              <span role="alert" className="text-term-red-default">
                {quote?.status === 'unsupported'
                  ? 'Gas Account unavailable on this network or custom RPC'
                  : quote?.reason
                  ? quoteErrors[quote.reason]
                  : 'Gas quote expired. Refresh to check again.'}
                <AskHint question="gasAccountFailed" />
              </span>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={retry}
              className="cursor-pointer text-term-brand-default hover:underline"
            >
              Refresh
            </button>
          </div>
        )}
      {!account &&
        (free || (quote?.free && (insufficientGas || quote.promotion))) && (
          <div className="flex items-center justify-between text-term-caption-1 text-term-text-sec">
            {free && !quote?.free && (
              <span role="alert">
                {pending ? 'Checking free Gas...' : 'Free Gas unavailable'}
              </span>
            )}
            <button
              type="button"
              className="text-term-brand-default"
              disabled={disabled}
              onClick={() => select(free ? 'native' : 'gasless')}
            >
              {free
                ? 'Use ' + nativeSymbol
                : quote?.promotion || 'Use Free Gas'}
            </button>
          </div>
        )}
      {(account || free) &&
        nativeBalanceWei !== undefined &&
        nativeBalanceWei < txValueWei && (
          <p role="alert" className="text-term-caption-1 text-term-red-default">
            Insufficient {nativeSymbol} for transaction value
          </p>
        )}
      {insufficientGas && !pending && (
        <p role="alert" className="text-term-caption-1 text-term-red-default">
          Insufficient {nativeSymbol} for gas
          <AskHint question="gasShort" />
        </p>
      )}
      {state.simulationFailed && !loading && (
        <p
          role="status"
          data-testid="terminal-gas-simulation-failed"
          className="text-term-caption-1 text-term-orange-default"
        >
          {t('page.signTx.simulationFailed', {
            defaultValue:
              'Transaction simulation failed. Gas estimate may be inaccurate.',
          })}
        </p>
      )}

      {error && (
        <p role="alert" className="text-term-caption-1 text-term-red-default">
          {error}
        </p>
      )}

      {open && !loading && (
        <div className="flex flex-col gap-10 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12">
          <div className="grid grid-cols-4 gap-6">
            {(['slow', 'normal', 'fast', 'custom'] as const).map((lvl) => {
              const info = gasLevels.find((g) => g.level === lvl);
              if (lvl !== 'custom' && !info) return null;
              const isSelected = selectedLevel === lvl;
              const priceWei = info
                ? BigInt(Math.max(1, Math.round(info.price)))
                : undefined;
              return (
                <button
                  key={lvl}
                  type="button"
                  disabled={disabled}
                  aria-pressed={isSelected}
                  onClick={() => {
                    if (lvl === 'custom' && !draft) {
                      state.setEditing(true);
                      setDraft({
                        level: selectedLevel,
                        price: customGwei,
                        priority: customPriorityGwei,
                        limit: customGasLimit,
                      });
                    }
                    selectPreset(lvl);
                    if (!draft && lvl !== 'custom') setOpen(false);
                  }}
                  className={cn(
                    'flex cursor-pointer flex-col items-center gap-2 rounded-term-element border border-solid px-6 py-6 text-center transition-colors disabled:opacity-50',
                    isSelected
                      ? 'border-term-brand-default bg-term-brand-1 text-term-title-1'
                      : 'border-term-line-card-sm bg-term-card-bg-small text-term-text-body hover:border-term-brand-4'
                  )}
                >
                  <span className="text-term-caption-2 font-medium">
                    {levelLabel(lvl)}
                  </span>
                  <span className="text-term-tag-label text-term-text-foot">
                    {priceWei !== undefined
                      ? formatGweiLabel(priceWei)
                      : 'Edit'}
                  </span>
                  {info && info.estimated_seconds > 0 && (
                    <span className="text-term-tag-label text-term-text-foot">
                      ~{info.estimated_seconds}s
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap justify-between gap-4 text-term-caption-1 text-term-text-sec">
            {nativeBalanceWei !== undefined && (
              <span>
                {t('page.signTx.myNativeTokenBalance')}{' '}
                {formatEthCost(nativeBalanceWei)} {nativeSymbol}
              </span>
            )}
            {median !== undefined && (
              <span>
                {t('page.signTx.gasPriceMedian')} {formatGweiLabel(median)}
              </span>
            )}
            {maxCostWei !== undefined && !account && !free && (
              <span>
                Max {formatEthCost(maxCostWei)} {nativeSymbol}
              </span>
            )}
          </div>
          {selectedLevel === 'custom' && (
            <div className="flex flex-col gap-8">
              <label className="flex flex-col gap-4 text-term-caption-1 text-term-text-foot">
                <span>
                  {supports1559 ? 'Max Fee (Gwei)' : 'Gas Price (Gwei)'}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={
                    supports1559 ? 'Max Fee (Gwei)' : 'Gas Price (Gwei)'
                  }
                  disabled={disabled}
                  value={customGwei}
                  onChange={(e) => setCustomGwei(e.target.value)}
                  className="h-[36px] w-full rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-10 font-mono text-term-body-14 font-normal text-term-title-1 focus:border-term-brand-default"
                />
              </label>

              {supports1559 && (
                <label className="flex flex-col gap-4 text-term-caption-1 text-term-text-foot">
                  <span>Max Priority Fee (Gwei)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="Max Priority Fee (Gwei)"
                    disabled={disabled}
                    value={customPriorityGwei}
                    onChange={(e) => setCustomPriorityGwei(e.target.value)}
                    className="h-[36px] w-full rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-10 font-mono text-term-body-14 font-normal text-term-title-1 focus:border-term-brand-default"
                  />
                </label>
              )}
            </div>
          )}

          <label className="flex flex-col gap-4 text-term-caption-1 text-term-text-foot">
            <span className="flex items-center justify-between gap-8">
              <span>Gas Limit</span>
              <span className="font-mono text-term-text-sec">
                Est. {estimatedGasUsed.toLocaleString()}
              </span>
            </span>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Gas Limit"
              disabled={disabled}
              value={customGasLimit}
              onChange={(e) => setCustomGasLimit(e.target.value)}
              className="h-[36px] w-full rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-10 font-mono text-term-body-14 font-normal text-term-title-1 focus:border-term-brand-default"
            />
          </label>
          {draft && (
            <div className="flex justify-end gap-12">
              <button
                type="button"
                disabled={disabled}
                className="text-term-text-sec"
                onClick={closeEditor}
              >
                {t('global.cancel')}
              </button>
              <button
                type="button"
                disabled={disabled || !!error}
                className="rounded-term-element bg-term-brand-default px-12 py-6 text-term-title-1 disabled:opacity-50"
                onClick={() => {
                  state.setEditing(false);
                  setDraft(undefined);
                  setOpen(false);
                }}
              >
                Apply Gas
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
