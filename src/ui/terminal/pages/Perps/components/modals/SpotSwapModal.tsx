import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { PERPS_MIN_SWAP_AMOUNT, SPOT_STABLE_COIN_NAME } from '@/constant/perps';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import { ReactComponent as RcIconAddDeposit } from '@/ui/assets/perps/IconAddDeposit.svg';
import { ReactComponent as RcIconInfo } from '@/ui/assets/info-cc.svg';
import { RcIconArrowDownCC } from '@/ui/assets/desktop/common';
import {
  ALL_PERPS_QUOTE_ASSETS,
  QUOTE_ASSET_ICON_MAP,
  getSpotBalanceKey,
} from '../../fundingConstants';
import { useTerminalPerpsStore as store } from '../../store';
import { usePerpsNav } from '../../hooks/useTerminalPerpsModalNav';
import { useTerminalPerpsOrders } from '../../hooks/useTerminalPerpsTrading';
import { getTerminalPerpsSDK } from '../../sdk';
import { PerpsTooltip } from '../common';
import { terminalPerpsToast as toast } from '../PerpsToast';
import { ThousandsNativeInput } from '../ThousandsNativeInput';
import { DismissLock } from './PerpsDialog';
import { ReadOnly, Spinner } from './controls';

let midsCache: { time: number; data: Record<string, string> } | null = null;
const MIDS_CACHE_TTL_MS = 30_000;

export function clearTerminalSpotMidsCache() {
  midsCache = null;
}

async function fetchTerminalSpotMids(): Promise<{
  data: Record<string, string>;
  failed: boolean;
}> {
  const now = Date.now();
  if (midsCache && now - midsCache.time < MIDS_CACHE_TTL_MS) {
    return { data: midsCache.data, failed: false };
  }
  try {
    const raw = await getTerminalPerpsSDK().info.getAllMids();
    const data = (raw as Record<string, string>) || {};
    midsCache = { time: now, data };
    return { data, failed: false };
  } catch {
    return { data: midsCache?.data || {}, failed: true };
  }
}

function CoinOption({ coin }: { coin: PerpsQuoteAsset }) {
  const Icon = QUOTE_ASSET_ICON_MAP[coin];
  return (
    <span className="flex items-center gap-8 text-term-title-1">
      <Icon className="h-20 w-20 shrink-0" />
      <span>{coin}</span>
    </span>
  );
}

function CoinSelectSheet({
  coins,
  getBalance,
  selectedCoin,
  onSelect,
  onCancel,
}: {
  coins: PerpsQuoteAsset[];
  getBalance: (coin: PerpsQuoteAsset) => number;
  selectedCoin: PerpsQuoteAsset;
  onSelect: (coin: PerpsQuoteAsset) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="absolute inset-0 z-20 flex flex-col justify-end bg-term-mask"
      onClick={onCancel}
    >
      <div
        className="flex max-h-[360px] flex-col rounded-t-[16px] border-t border-solid border-term-line-card-sm bg-term-bg-1 px-16 pt-16 pb-20"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative mb-16 flex items-center justify-center">
          <span className="text-term-title-20 font-medium text-term-title-1">
            {t('component.TokenSelector.header.title')}
          </span>
          <button
            type="button"
            aria-label={t('global.closeButton')}
            onClick={onCancel}
            className="absolute right-0 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-text-body hover:text-term-title-1"
          >
            <RcIconCloseCC viewBox="0 0 20 20" className="shrink-0 h-16 w-16" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {coins.map((c) => {
            const selected = selectedCoin === c;
            return (
              <button
                type="button"
                key={c}
                aria-pressed={selected}
                onClick={() => onSelect(c)}
                className={cn(
                  'mb-6 flex h-[48px] w-full cursor-pointer items-center justify-between rounded-term-element border border-solid bg-term-card-bg-small px-16 text-term-caption-2 font-medium text-term-title-1',
                  selected
                    ? 'border-term-brand-default'
                    : 'border-transparent hover:border-term-brand-default'
                )}
              >
                <CoinOption coin={c} />
                <span className="tabular-nums text-term-title-1">
                  {new BigNumber(getBalance(c))
                    .decimalPlaces(2, BigNumber.ROUND_DOWN)
                    .toFixed()}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function SpotSwapModal() {
  const { t } = useTranslation();
  const {
    source,
    target,
    disableSwitch,
    openPerpsPopup,
    closePerpsPopup,
  } = usePerpsNav();
  const { spotStableCoinSwap } = useTerminalPerpsOrders();
  const spotBalancesMap = store((s) => s.spotState.balancesMap);
  const isLogin = store((s) => s.isLogin);
  const lock = useContext(DismissLock);

  const getSpotBalance = (coin: PerpsQuoteAsset) =>
    Number(spotBalancesMap[getSpotBalanceKey(coin)]?.available || 0);

  const initialPair = useRef<{
    from: PerpsQuoteAsset;
    to: PerpsQuoteAsset;
  } | null>(null);
  if (!initialPair.current) {
    if (target && target !== 'USDC') {
      initialPair.current = {
        from: 'USDC',
        to: target,
      };
    } else if (source) {
      initialPair.current = {
        from: source,
        to: source === 'USDC' ? 'USDT' : 'USDC',
      };
    } else if (target === 'USDC') {
      initialPair.current = { from: 'USDC', to: 'USDT' };
    } else {
      const funded = ALL_PERPS_QUOTE_ASSETS.map((coin) => ({
        coin,
        bal: Number(spotBalancesMap[getSpotBalanceKey(coin)]?.available || 0),
      }))
        .filter((item) => item.bal > 0)
        .sort((a, b) => b.bal - a.bal);
      if (!funded.length) {
        initialPair.current = { from: 'USDC', to: 'USDT' };
      } else if (funded[0].coin === 'USDC') {
        const nextNonUsdc = funded.find((i) => i.coin !== 'USDC');
        initialPair.current = {
          from: 'USDC',
          to: nextNonUsdc?.coin || 'USDT',
        };
      } else {
        initialPair.current = { from: funded[0].coin, to: 'USDC' };
      }
    }
  }

  const [fromCoin, setFromCoin] = useState<PerpsQuoteAsset>(
    initialPair.current.from
  );
  const [toCoin, setToCoin] = useState<PerpsQuoteAsset>(initialPair.current.to);
  const [amount, setAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [coinSelectFor, setCoinSelectFor] = useState<'from' | 'to' | null>(
    null
  );
  const [midPrices, setMidPrices] = useState<Record<string, string>>(
    () => midsCache?.data || {}
  );
  const [midFallback, setMidFallback] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchTerminalSpotMids().then(({ data, failed }) => {
      if (!alive) return;
      setMidPrices(data);
      setMidFallback(failed && Object.keys(data).length === 0);
    });
    return () => {
      alive = false;
    };
  }, []);

  const fromBalanceBN = useMemo(
    () =>
      new BigNumber(
        spotBalancesMap[getSpotBalanceKey(fromCoin)]?.available || 0
      ),
    [fromCoin, spotBalancesMap]
  );
  const amountBN = useMemo(() => new BigNumber(amount || 0), [amount]);

  const midBN = useMemo(() => {
    if (fromCoin === toCoin) return new BigNumber(1);
    const nonUsdc = fromCoin === 'USDC' ? toCoin : fromCoin;
    if (nonUsdc === 'USDC') return new BigNumber(1);
    const spotName =
      SPOT_STABLE_COIN_NAME[nonUsdc as Exclude<PerpsQuoteAsset, 'USDC'>];
    const raw = midPrices[spotName] || midPrices[nonUsdc] || '1';
    const n = new BigNumber(raw);
    return n.isFinite() && n.gt(0) ? n : new BigNumber(1);
  }, [fromCoin, toCoin, midPrices]);

  const receiveAmountStr = useMemo(() => {
    if (!amountBN.isFinite() || amountBN.lte(0)) return '0';
    const isBuy = fromCoin === 'USDC';
    const converted = isBuy ? amountBN.dividedBy(midBN) : amountBN.times(midBN);
    return converted.decimalPlaces(4, BigNumber.ROUND_DOWN).toFixed();
  }, [amountBN, midBN, fromCoin]);

  const errorMessage = useMemo(() => {
    if (!amount) return '';
    if (!amountBN.isFinite() || amountBN.lt(PERPS_MIN_SWAP_AMOUNT)) {
      return t('page.perps.PerpsSpotSwap.minimumAmount', {
        amount: PERPS_MIN_SWAP_AMOUNT,
      });
    }
    if (amountBN.gt(fromBalanceBN)) {
      return t('page.perps.PerpsSpotSwap.insufficientBalance');
    }
    return '';
  }, [amount, amountBN, fromBalanceBN, t]);

  const invalidPair =
    fromCoin === toCoin || (fromCoin !== 'USDC' && toCoin !== 'USDC');
  const canSubmit =
    isLogin && !invalidPair && !errorMessage && amountBN.gt(0) && !submitting;

  // Desktop parity (B07): preserve typed amount when switching coins.
  const handleSelectCoin = (v: PerpsQuoteAsset) => {
    if (coinSelectFor === 'from') {
      setFromCoin(v);
      if (v !== 'USDC') setToCoin('USDC');
      else if (v === toCoin) setToCoin('USDT');
    } else if (coinSelectFor === 'to') {
      setToCoin(v);
      if (v !== 'USDC') setFromCoin('USDC');
      else if (v === fromCoin) setFromCoin('USDT');
    }
    setCoinSelectFor(null);
  };

  const handlePercent = (pct: number) => {
    if (fromBalanceBN.lte(0) || submitting) return;
    setAmount(
      fromBalanceBN.times(pct).decimalPlaces(4, BigNumber.ROUND_DOWN).toFixed()
    );
  };

  const handleSwap = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    lock?.(true);
    try {
      const isBuy = fromCoin === 'USDC';
      const nonUsdc = (isBuy ? toCoin : fromCoin) as 'USDT' | 'USDH' | 'USDE';
      await spotStableCoinSwap(
        nonUsdc,
        isBuy,
        amountBN.toFixed(),
        midBN.toFixed()
      );
      toast.success(t('page.perps.PerpsSpotSwap.swapSuccess'));
      closePerpsPopup();
    } catch (error) {
      toast.error(error);
    } finally {
      lock?.(false);
      setSubmitting(false);
    }
  };

  const sortedCoins = useMemo(
    () =>
      [...ALL_PERPS_QUOTE_ASSETS].sort(
        (a, b) => getSpotBalance(b) - getSpotBalance(a)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spotBalancesMap]
  );

  const renderCoinButton = (
    coin: PerpsQuoteAsset,
    side: 'from' | 'to',
    variant: 'row' | 'pill'
  ) => {
    const locked = Boolean(disableSwitch);
    const Icon = QUOTE_ASSET_ICON_MAP[coin];
    const open = () => {
      if (!locked && !submitting) setCoinSelectFor(side);
    };
    if (variant === 'row') {
      return (
        <button
          type="button"
          aria-label={`Swap to ${coin}`}
          disabled={locked || submitting}
          onClick={open}
          className={cn(
            'flex w-full items-center justify-between rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 py-12',
            !(locked || submitting) &&
              'cursor-pointer hover:border-term-brand-default',
            (locked || submitting) && 'cursor-default'
          )}
        >
          <span className="flex items-center gap-6">
            <Icon className="h-20 w-20" />
            <span className="text-term-caption-2 font-medium text-term-title-1">
              {coin}
            </span>
          </span>
          {!locked && (
            <RcIconArrowDownCC
              viewBox="0 0 16 16"
              className="shrink-0 h-14 w-14 text-term-text-foot"
            />
          )}
        </button>
      );
    }
    return (
      <button
        type="button"
        aria-label={`Swap from ${coin}`}
        disabled={locked || submitting}
        onClick={open}
        className={cn(
          'flex shrink-0 items-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small p-6',
          !(locked || submitting) &&
            'cursor-pointer hover:border-term-brand-default',
          (locked || submitting) && 'cursor-default'
        )}
      >
        <Icon className="h-20 w-20" />
        <span className="text-term-body-14 font-medium text-term-title-1">
          {coin}
        </span>
        {!locked && (
          <RcIconArrowDownCC
            viewBox="0 0 16 16"
            className="shrink-0 h-16 w-16 text-term-text-foot"
          />
        )}
      </button>
    );
  };

  return (
    <div className="relative flex h-[540px] max-h-[calc(100dvh-40px)] flex-col overflow-hidden bg-term-bg-1 font-term text-term-body-14 text-term-title-1">
      <div className="relative flex h-[56px] shrink-0 items-center justify-center px-20">
        <h3 className="m-0 text-term-title-20 font-medium text-term-title-1">
          {t('page.perps.PerpsSpotSwap.title')}
        </h3>
        <button
          type="button"
          aria-label={t('global.closeButton')}
          disabled={submitting}
          onClick={closePerpsPopup}
          className="absolute right-16 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-text-body hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RcIconCloseCC viewBox="0 0 20 20" className="shrink-0 h-16 w-16" />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-20 overflow-y-auto px-20 py-12">
        {!isLogin && <ReadOnly />}

        <div className="flex flex-col gap-6">
          <span className="text-term-body-14 font-medium text-term-title-1">
            {t('page.perps.PerpsSpotSwap.to')}
          </span>
          {renderCoinButton(toCoin, 'to', 'row')}
        </div>

        <div className="flex flex-col gap-6">
          <div className="flex items-center justify-between">
            <span className="text-term-body-14 font-medium text-term-title-1">
              {t('page.perps.PerpsSpotSwap.from')}
            </span>
            <div className="flex items-center gap-6">
              <span className="text-term-caption-2 text-term-text-foot tabular-nums">
                {t('page.perps.PerpsSpotSwap.balance')}:{' '}
                {fromBalanceBN.decimalPlaces(4, BigNumber.ROUND_DOWN).toFixed()}
              </span>
              {fromCoin === 'USDC' && (
                <button
                  type="button"
                  aria-label="Deposit USDC"
                  disabled={submitting}
                  onClick={() => openPerpsPopup('deposit')}
                  className="inline-flex h-16 w-16 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent p-0 text-term-brand-default hover:opacity-80 disabled:opacity-40"
                >
                  <RcIconAddDeposit
                    viewBox="0 0 14 14"
                    className="shrink-0 h-16 w-16"
                  />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-16 py-20">
            <ThousandsNativeInput
              aria-label="Amount"
              inputMode="decimal"
              value={amount}
              disabled={submitting}
              placeholder="0"
              onChange={(e) => {
                const v = e.target.value;
                if (/^\d*\.?\d*$/.test(v)) setAmount(v);
              }}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-term-data-28 font-medium text-term-title-1 outline-none placeholder:text-term-text-info"
            />
            {renderCoinButton(fromCoin, 'from', 'pill')}
          </div>

          <div className="flex gap-6">
            {[0.25, 0.5, 0.75, 1].map((p) => (
              <button
                key={p}
                type="button"
                disabled={submitting}
                onClick={() => handlePercent(p)}
                className={cn(
                  'h-[36px] flex-1 cursor-pointer rounded-term-element border border-solid border-transparent bg-term-card-bg-large text-term-caption-2 text-term-text-body',
                  'hover:border-term-brand-default hover:text-term-brand-default',
                  'disabled:cursor-not-allowed disabled:opacity-50'
                )}
              >
                {p === 1 ? t('page.perps.PerpsSpotSwap.max') : `${p * 100}%`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          {errorMessage ? (
            <span
              role="alert"
              className="text-term-caption-2 text-term-red-default"
            >
              {errorMessage}
            </span>
          ) : (
            <>
              <span className="flex items-center gap-4 text-term-caption-2 text-term-text-foot">
                {t('page.perps.PerpsSpotSwap.estReceive')}
                <PerpsTooltip
                  title={t('page.perps.PerpsSpotSwap.estReceiveTooltip')}
                >
                  <span className="inline-flex items-center">
                    <RcIconInfo
                      viewBox="0 0 14 14"
                      className="shrink-0 h-14 w-14 text-term-text-foot"
                    />
                  </span>
                </PerpsTooltip>
              </span>
              <span className="text-term-caption-2 tabular-nums text-term-text-body">
                {receiveAmountStr} {toCoin}
              </span>
            </>
          )}
        </div>

        {midFallback && (
          <span className="text-term-caption-1 text-term-orange-default">
            Live price unavailable. This estimate and the order use a 1:1 rate.
          </span>
        )}
      </div>

      <div className="shrink-0 border-t border-solid border-term-line px-20 py-16">
        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => void handleSwap()}
          className={cn(
            'flex h-[48px] w-full cursor-pointer items-center justify-center gap-8 rounded-term-element border-0 bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:opacity-90',
            'disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40'
          )}
        >
          {submitting && <Spinner />}
          {t('page.perps.PerpsSpotSwap.swapBtn')}
        </button>
      </div>

      {coinSelectFor !== null && (
        <CoinSelectSheet
          coins={sortedCoins}
          getBalance={getSpotBalance}
          selectedCoin={coinSelectFor === 'to' ? toCoin : fromCoin}
          onSelect={handleSelectCoin}
          onCancel={() => setCoinSelectFor(null)}
        />
      )}
    </div>
  );
}
