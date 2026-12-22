import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GasLevel } from '@rabby-wallet/rabby-api/dist/types';
import type {
  TerminalGasOverride,
  TerminalSigningRequestView,
} from '@/background/service/terminalSigning';
import { findChainByID, getEthChain } from '@/utils/chain';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';

type GasLevelKey = 'slow' | 'normal' | 'fast' | 'custom';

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

function weiToGweiString(wei: bigint): string {
  const whole = wei / GWEI;
  const frac = wei % GWEI;
  if (frac === 0n) return whole.toString();
  const padded = frac
    .toString()
    .padStart(9, '0')
    .slice(0, 4)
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
  readonly loading: boolean;
  readonly loadFailed: boolean;
  readonly supports1559: boolean;
  readonly nativeSymbol: string;
  readonly nativePriceUsd?: number;
  readonly nativeBalanceWei?: bigint;
  readonly txValueWei: bigint;
  readonly estimatedGasUsed: bigint;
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
  enabled: boolean
): TerminalGasState {
  const wallet = useWallet();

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
  const [gasLevels, setGasLevels] = useState<GasLevel[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<GasLevelKey>('normal');
  const [customGwei, setCustomGwei] = useState('');
  const [customPriorityGwei, setCustomPriorityGwei] = useState('');
  const [customGasLimit, setCustomGasLimit] = useState('');

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      setLoadFailed(false);
      setGasLevels([]);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadFailed(false);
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
        const is1559 = Boolean(chain?.eip?.['1559']);
        if (active) {
          setSupports1559(is1559);
          setNativeSymbol(chain?.nativeTokenSymbol || 'ETH');
          setTxValueWei(parseBigIntSafe(display.tx.value) ?? 0n);
        }

        const baseTx = {
          chainId: request.chainId,
          from: display.tx.from,
          to: display.tx.to || '',
          value: display.tx.value || '0x0',
          data: display.tx.data || '0x',
        };

        const rpcEstimate = async (): Promise<bigint | undefined> => {
          const explicit = parseBigIntSafe(display.tx.gas);
          if (explicit && explicit >= MIN_GAS_LIMIT) return explicit;
          if (typeof wallet.requestETHRpc !== 'function' || !chain?.serverId) {
            return undefined;
          }
          try {
            const est = await wallet.requestETHRpc(
              { method: 'eth_estimateGas', params: [baseTx] },
              chain.serverId
            );
            const parsed =
              typeof est === 'string' ? parseBigIntSafe(est) : undefined;
            if (parsed && parsed > 0n) return parsed;
          } catch {
            // Fall through to fallback estimate.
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

        const [est, levels, usdPrice, balance] = await Promise.all([
          rpcEstimate(),
          loadLevels(),
          loadNativeTokenPrice(),
          loadBalance(),
        ]);
        if (!active) return;

        const baseEstimate = est ?? FALLBACK_GAS_ESTIMATE;
        const bufferedLimit = display.tx.gas
          ? baseEstimate
          : (baseEstimate * 3n) / 2n;
        const clampedLimit =
          bufferedLimit < MIN_GAS_LIMIT
            ? MIN_GAS_LIMIT
            : bufferedLimit > MAX_GAS_LIMIT
            ? MAX_GAS_LIMIT
            : bufferedLimit;

        setEstimatedGasUsed(baseEstimate);
        setCustomGasLimit(clampedLimit.toString());
        setNativePriceUsd(usdPrice);
        setNativeBalanceWei(balance);

        const usableLevels = levels.filter(
          (g) =>
            (g.level === 'slow' ||
              g.level === 'normal' ||
              g.level === 'fast') &&
            typeof g.price === 'number' &&
            g.price > 0
        );
        if (usableLevels.length === 0) {
          setLoadFailed(true);
        } else {
          setGasLevels(usableLevels);
          const normal =
            usableLevels.find((g) => g.level === 'normal') ?? usableLevels[0];
          const normalWei = BigInt(Math.max(1, Math.round(normal.price)));
          const priorityWei =
            typeof normal.priority_price === 'number' &&
            normal.priority_price >= 0
              ? BigInt(Math.round(normal.priority_price))
              : normalWei;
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
  }, [enabled, wallet, request.requestId, request.accountRef, request.chainId]);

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
      gasLimitBig > MAX_GAS_LIMIT
    ) {
      return {
        gasOverride: undefined,
        valid: false,
        error: `Gas limit must be between ${MIN_GAS_LIMIT.toLocaleString()} and ${MAX_GAS_LIMIT.toLocaleString()}`,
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

  return {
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
    gasOverride: enabled ? computed.gasOverride : undefined,
    valid: enabled ? computed.valid : true,
    error: computed.error,
    estimatedCostWei: computed.estimatedCostWei,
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

  const insufficientGas =
    nativeBalanceWei !== undefined &&
    maxCostWei !== undefined &&
    nativeBalanceWei < maxCostWei + txValueWei;

  if (!loading && (loadFailed || gasLevels.length === 0)) {
    return null;
  }

  const estimatedUsd =
    nativePriceUsd !== undefined && estimatedCostWei !== undefined
      ? (Number(estimatedCostWei) / 1e18) * nativePriceUsd
      : undefined;

  return (
    <div
      data-testid="terminal-gas-selector"
      className="flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-10"
    >
      <div className="flex items-center justify-between gap-8">
        <div className="flex min-w-0 items-center gap-6">
          <svg
            viewBox="0 0 16 16"
            className="h-14 w-14 shrink-0 text-term-brand-default"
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
          {loading ? (
            <div className="h-[16px] w-[120px] rounded-[4px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse" />
          ) : (
            <div className="flex min-w-0 flex-wrap items-baseline gap-6">
              {estimatedUsd !== undefined && (
                <span className="text-term-body-14 font-bold text-term-brand-default">
                  {formatUsdCost(estimatedUsd)}
                </span>
              )}
              {estimatedCostWei !== undefined && (
                <span className="truncate font-mono text-term-caption-1 text-term-text-foot">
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
          onClick={() => setOpen((v) => !v)}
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

      {insufficientGas && (
        <p role="alert" className="text-term-caption-1 text-term-red-default">
          Insufficient {nativeSymbol} for gas
        </p>
      )}

      {error && (
        <p role="alert" className="text-term-caption-1 text-term-red-default">
          {error}
        </p>
      )}

      {open && !loading && (
        <div className="flex flex-col gap-10 border-t border-solid border-term-line pt-10">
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
                  onClick={() => selectPreset(lvl)}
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
                </button>
              );
            })}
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
        </div>
      )}
    </div>
  );
};
