import React, { useMemo, useState } from 'react';
import { Skeleton } from 'antd';
import { useRequest } from 'ahooks';
import BigNumber from 'bignumber.js';
import clsx from 'clsx';
import { formatUnits, parseUnits } from 'ethers/lib/utils';
import { useTranslation } from 'react-i18next';
import type { Abi, Address } from 'viem';

import {
  UNIV2_PAIR_ABI,
  UNIV3_POOL_ABI,
  buildUniv2AddLiquidityTx,
  buildUniv2RemoveLiquidityTx,
  buildUniv3DecreaseAndCollectTx,
  buildUniv3IncreaseLiquidityTx,
  buildUniv3MintTx,
  getSqrtRatioAtUniv3Tick,
  getUniv3AmountsForLiquidity,
  getUniv3LiquidityForAmount0,
  getUniv3LiquidityForAmount1,
  quoteUniv2AddLiquidity,
  quoteUniv3DecreaseLiquidity,
  quoteUniv3Liquidity,
  quoteUniv3RangeDeposit,
} from '@rabby-wallet/staking-sdk';
import type {
  StakingPool as SdkStakingPool,
  Univ3QuotePoolState,
} from '@rabby-wallet/staking-sdk';

import type { Account } from '@/background/service/preference';
import { ReactComponent as RcIconWarningCC } from '@/ui/assets/warning-cc.svg';
import { formatPrice, isSameAddress, useWallet } from '@/ui/utils';

import {
  ActionFooter,
  ActionSheet,
  AmountInput,
  PercentPicker,
  ReceivePreview,
  ReceiveRow,
  loadSheetToken,
  usdText,
} from './ActionSheet';
import type { StakingPool } from '../types';
import type { StakingPositionItem } from '../hooks/useStakingPositionSummary';
import type { StakingUniv3RangeBps } from '../hooks/useStakingPendingActions';
import { useStakingSubmit } from '../hooks/useStakingSubmit';
import {
  formatStakingAmount,
  formatStakingUsd,
  isStakingAmountPrecisionExceeded,
} from '../utils/format';
import {
  readStakingContract,
  resolveStakingUniv2Entry,
  resolveStakingUniv3Entry,
} from '../utils/tx';
import { isFullUniv3Withdraw } from '../utils/univ3Withdraw';

type Side = 0 | 1;

const SIDES = [0, 1] as const;
const SLIPPAGE_BPS = 50;
const RANGE_PRESETS = [100, 1_000, 2_000, 4_000];
const PRICE_DIFF_CONFIRM_THRESHOLD = 0.05;
const Q96 = new BigNumber(2).pow(96);

const toBigInt = (value?: string | bigint | number | null) => {
  try {
    return BigInt(value || 0);
  } catch {
    return 0n;
  }
};

const toRaw = (amount: string, decimals?: number) => {
  try {
    return decimals === undefined
      ? '0'
      : parseUnits(amount || '0', decimals).toString();
  } catch {
    return '0';
  }
};

const toInput = (raw: bigint, decimals: number) => {
  const text = formatUnits(raw.toString(), decimals);
  return text.includes('.') ? text.replace(/\.?0+$/, '') || '0' : text;
};

const withSlippage = (raw: bigint) =>
  ((raw * BigInt(10000 - SLIPPAGE_BPS)) / 10000n).toString();

const toDeadline = () => Math.floor(Date.now() / 1000 + 20 * 60).toString();

const formatBps = (bps: number, sign: '-' | '+') =>
  bps === 0 ? '0%' : `${sign}${new BigNumber(bps).div(100).toFixed()}%`;

const formatPoolPrice = (value: BigNumber) =>
  value.isFinite() && value.gt(0) ? formatPrice(value.toFixed()) : '-';

const getSqrtRange = (tickLower: number, tickUpper: number) => {
  const lower = BigInt(getSqrtRatioAtUniv3Tick(tickLower).toString());
  const upper = BigInt(getSqrtRatioAtUniv3Tick(tickUpper).toString());
  return lower < upper
    ? { sqrtA: lower, sqrtB: upper }
    : { sqrtA: upper, sqrtB: lower };
};

/**
 * The other token's amount that pairs with `amount` of `side` in a position's
 * range, or null when the price sits outside the range on that side.
 */
const quotePositionCounter = (
  poolState: Univ3QuotePoolState,
  tickLower: number,
  tickUpper: number,
  side: Side,
  amount: bigint
) => {
  const sqrtX = BigInt(poolState.sqrtPriceX96.toString());
  const { sqrtA, sqrtB } = getSqrtRange(tickLower, tickUpper);
  if (amount <= 0n || (side === 0 ? sqrtX >= sqrtB : sqrtX <= sqrtA)) {
    return null;
  }
  const liquidity =
    side === 0
      ? getUniv3LiquidityForAmount0({
          sqrtRatioAX96: sqrtX > sqrtA ? sqrtX : sqrtA,
          sqrtRatioBX96: sqrtB,
          amount0: amount,
        })
      : getUniv3LiquidityForAmount1({
          sqrtRatioAX96: sqrtA,
          sqrtRatioBX96: sqrtX < sqrtB ? sqrtX : sqrtB,
          amount1: amount,
        });
  if (liquidity <= 0n) {
    return 0n;
  }
  const amounts = getUniv3AmountsForLiquidity({
    sqrtRatioX96: sqrtX,
    sqrtRatioAX96: sqrtA,
    sqrtRatioBX96: sqrtB,
    liquidity,
    roundUp: true,
  });
  return side === 0 ? amounts.amount1 : amounts.amount0;
};

export const LpActionModal = ({
  action,
  pool,
  account,
  position,
  onCancel,
  onSubmitted,
}: {
  action: 'deposit' | 'withdraw';
  pool: StakingPool;
  account: Account;
  position?: StakingPositionItem | null;
  onCancel: () => void;
  onSubmitted: (payload: {
    hash: string;
    expectedBurnTokenId?: string;
    univ3Range?: StakingUniv3RangeBps;
  }) => void;
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const deposit = action === 'deposit';
  const isV2 = pool.type === 'univ2';
  const isV3 = pool.type === 'univ3';
  const nft = position?.raw?.univ3;
  // V2 and an existing V3 position take one amount and derive the other; a
  // new V3 range takes both.
  const v3Range = isV3 && deposit && !nft;
  const paired = deposit && (isV2 || (isV3 && !!nft));
  const { label, disabledReason, submitting, submit } = useStakingSubmit({
    account,
    pool,
    action,
  });
  const [amounts, setAmounts] = useState(['', '']);
  const [side, setSide] = useState<Side>(0);
  const [rangeBps, setRangeBps] = useState(2_000);
  const [acceptedPrice, setAcceptedPrice] = useState<string | null>(null);
  const [percent, setPercent] = useState(100);
  const [token0, token1] = pool.tokens.supplies;

  const { data: tokens, loading } = useRequest(
    () =>
      Promise.all(
        [token0, token1].map((token) =>
          loadSheetToken(
            wallet,
            account.address,
            token.chain_id || pool.chain_id,
            token,
            token.id
          )
        )
      ),
    {
      ready: !!token0 && !!token1,
      refreshDeps: [account.address, pool.chain_id, pool.id, action],
    }
  );

  // The SDK rejects an entry whose pair or pool is not `pool_address`, so
  // that address can be read while the entry resolves.
  const read = (
    address: string,
    abi: Abi,
    functionName: string,
    args?: readonly unknown[]
  ) =>
    readStakingContract({
      wallet,
      chainServerId: pool.chain_id,
      account,
      address: address as Address,
      abi,
      functionName,
      args,
    });
  const { data: v2 } = useRequest(
    async () => {
      const readPair = (pair: string) =>
        Promise.all([
          read(pair, UNIV2_PAIR_ABI, 'getReserves'),
          read(pair, UNIV2_PAIR_ABI, 'totalSupply'),
          read(pair, UNIV2_PAIR_ABI, 'balanceOf', [account.address]),
        ]);
      const [entry, early] = await Promise.all([
        resolveStakingUniv2Entry({ wallet, pool, account }),
        pool.pool_address ? readPair(pool.pool_address) : undefined,
      ]);
      const [reserves, totalSupply, lpBalance] =
        early || (await readPair(entry.pair));
      return {
        entry,
        reserve0: BigInt(String((reserves as readonly unknown[])[0] || 0)),
        reserve1: BigInt(String((reserves as readonly unknown[])[1] || 0)),
        totalSupply: BigInt(String(totalSupply || 0)),
        lpBalance: BigInt(String(lpBalance || 0)),
      };
    },
    { ready: isV2, refreshDeps: [account.address, pool.chain_id, pool.id] }
  );
  const { data: v3 } = useRequest(
    async () => {
      const [entry, early] = await Promise.all([
        resolveStakingUniv3Entry({ wallet, pool, account }),
        pool.pool_address
          ? read(pool.pool_address, UNIV3_POOL_ABI, 'slot0')
          : undefined,
      ]);
      const slot0 = (early ||
        (await read(
          entry.pool,
          UNIV3_POOL_ABI,
          'slot0'
        ))) as readonly unknown[];
      const state = {
        sqrtPriceX96: String(slot0[0]),
        tickCurrent: Number(slot0[1]),
        tickSpacing: entry.tickSpacing,
        token0: entry.token0,
        token1: entry.token1,
        fee: entry.fee,
      };
      return { entry, state };
    },
    { ready: isV3, refreshDeps: [account.address, pool.chain_id, pool.id] }
  );
  const entry = v2?.entry || v3?.entry;
  const poolState = v3?.state;

  // Tokens in the pool's own token0/token1 order once the entry is known.
  const byEntry = <T,>(list: T[] | undefined, id: (item: T) => string) =>
    SIDES.map(
      (i) =>
        list?.find((item) =>
          isSameAddress(id(item), (i ? entry?.token1 : entry?.token0) || '')
        ) || list?.[i]
    );
  const infos = byEntry(tokens, (info) => info.token!.id);
  const previewTokens = byEntry(pool.tokens.supplies, (token) => token.id);

  const exceeds = (value: string, i: Side) =>
    deposit &&
    !!value &&
    isStakingAmountPrecisionExceeded(value, infos[i]?.decimals);
  const rawOf = (value: string, i: Side) =>
    exceeds(value, i) ? '0' : toRaw(value, infos[i]?.decimals);

  const typed = amounts[side];
  const typedRaw = rawOf(typed, side);
  const other: Side = side ? 0 : 1;
  let v2Quote: ReturnType<typeof quoteUniv2AddLiquidity> | null = null;
  let counter: bigint | null = null;
  if (paired && typed) {
    try {
      if (isV2 && v2) {
        v2Quote = quoteUniv2AddLiquidity({
          reserve0: v2.reserve0,
          reserve1: v2.reserve1,
          amount0Desired: side ? undefined : typedRaw,
          amount1Desired: side ? typedRaw : undefined,
          slippageBps: SLIPPAGE_BPS,
        });
        counter = (side ? v2Quote.amount0 : v2Quote.amount1) || null;
      } else if (nft && poolState && infos[0] && infos[1]) {
        counter = quotePositionCounter(
          poolState,
          nft.tickLower,
          nft.tickUpper,
          side,
          BigInt(typedRaw)
        );
      }
    } catch {
      counter = null;
    }
  }
  const counterText =
    counter !== null && infos[other]
      ? toInput(counter, infos[other]!.decimals)
      : '';
  const shown = paired
    ? SIDES.map((i) => (i === side ? typed : counterText))
    : amounts;
  const raws = SIDES.map((i) => rawOf(shown[i], i));
  const precisionError = SIDES.map((i) => exceeds(shown[i], i));

  // An existing V3 position out of range takes only the token it holds.
  const disabled = (() => {
    if (!deposit || !nft || !poolState) {
      return [false, false];
    }
    try {
      const sqrtX = BigInt(poolState.sqrtPriceX96.toString());
      const { sqrtA, sqrtB } = getSqrtRange(nft.tickLower, nft.tickUpper);
      return [sqrtX > sqrtA && sqrtX >= sqrtB, sqrtX <= sqrtA];
    } catch {
      return [false, false];
    }
  })();

  const [raw0, raw1] = raws;
  const [shown0, shown1] = shown;
  const v3Quote = useMemo(() => {
    if (!isV3 || !poolState || !deposit) {
      return null;
    }
    try {
      if (nft) {
        return quoteUniv3Liquidity({
          poolState,
          amount0Desired: raw0,
          amount1Desired: raw1,
          tickLower: nft.tickLower,
          tickUpper: nft.tickUpper,
          slippageBps: SLIPPAGE_BPS,
        });
      }
      const positive = [toBigInt(raw0) > 0n, toBigInt(raw1) > 0n];
      if (shown0 === '' || shown1 === '' || !positive.some(Boolean)) {
        return null;
      }
      return quoteUniv3RangeDeposit({
        poolState,
        amount0Desired: raw0,
        amount1Desired: raw1,
        rangeStrategy:
          positive[0] && positive[1]
            ? {
                type: 'amount-ratio',
                constraints: {
                  mustIncludeCurrentPrice: true,
                  targetWidthBps: rangeBps,
                  maxWidthBps: rangeBps,
                },
              }
            : {
                type: 'single-sided',
                side: positive[0] ? 'token0' : 'token1',
                widthBps: rangeBps,
                gapBps: 0,
              },
        slippageBps: SLIPPAGE_BPS,
      });
    } catch {
      return null;
    }
  }, [isV3, poolState, deposit, nft, raw0, raw1, shown0, shown1, rangeBps]);
  const quotedRange = (v3Quote as { range?: StakingUniv3RangeBps } | null)
    ?.range;

  const v2Withdraw =
    isV2 && v2 && !deposit && v2.totalSupply > 0n && v2.lpBalance > 0n
      ? (() => {
          const liquidity = (v2.lpBalance * BigInt(percent)) / 100n;
          const amount0 = (liquidity * v2.reserve0) / v2.totalSupply;
          const amount1 = (liquidity * v2.reserve1) / v2.totalSupply;
          return {
            liquidity,
            amount0,
            amount1,
            amount0Min: withSlippage(amount0),
            amount1Min: withSlippage(amount1),
          };
        })()
      : null;
  let v3Withdraw: ReturnType<typeof quoteUniv3DecreaseLiquidity> | null = null;
  if (isV3 && nft && poolState && !deposit) {
    try {
      const liquidity = (
        (toBigInt(nft.liquidity) * BigInt(percent)) /
        100n
      ).toString();
      v3Withdraw =
        BigInt(liquidity) > 0n
          ? quoteUniv3DecreaseLiquidity({
              poolState,
              tickLower: nft.tickLower,
              tickUpper: nft.tickUpper,
              liquidity,
              slippageBps: SLIPPAGE_BPS,
              tokensOwed0: nft.tokensOwed0,
              tokensOwed1: nft.tokensOwed1,
            })
          : null;
    } catch {
      v3Withdraw = null;
    }
  }
  const burnTokenId =
    nft &&
    v3Withdraw &&
    isFullUniv3Withdraw({
      positionLiquidity: nft.liquidity,
      withdrawLiquidity: v3Withdraw.decreaseLiquidityParams.liquidity,
    })
      ? nft.tokenId
      : undefined;

  const required = SIDES.map((i) =>
    !deposit
      ? 0n
      : isV2
        ? (i ? v2Quote?.amount1 : v2Quote?.amount0) || 0n
        : isV3
          ? (i ? v3Quote?.amount1 : v3Quote?.amount0) || toBigInt(raws[i])
          : 0n
  );
  const insufficient = SIDES.map(
    (i) =>
      deposit &&
      required[i] >
        toBigInt(toRaw(String(infos[i]?.balance || '0'), infos[i]?.decimals))
  );
  const short = SIDES.map(
    (i) => insufficient[i] && infos[i]?.token?.symbol
  ).filter(Boolean);
  const balanceError = short.length
    ? t('page.staking.actionModal.insufficientBalance', {
        symbols: short.join(' & '),
      })
    : '';

  const priceDiff = (() => {
    const [info0, info1] = infos;
    if (!deposit || !info0 || !info1) {
      return null;
    }
    const price0 = new BigNumber(info0.apiPrice || 0);
    const price1 = new BigNumber(info1.apiPrice || 0);
    if (
      !price0.isFinite() ||
      !price1.isFinite() ||
      price0.lte(0) ||
      price1.lte(0)
    ) {
      return null;
    }
    const scale = new BigNumber(10).pow(info0.decimals - info1.decimals);
    const sqrtPrice = new BigNumber(poolState?.sqrtPriceX96 || NaN);
    const poolPrice = v2
      ? v2.reserve0 > 0n && v2.reserve1 > 0n
        ? new BigNumber(v2.reserve1.toString())
            .div(v2.reserve0.toString())
            .multipliedBy(scale)
        : null
      : sqrtPrice.isFinite() && sqrtPrice.gt(0)
        ? sqrtPrice.div(Q96).pow(2).multipliedBy(scale)
        : null;
    if (!poolPrice || !poolPrice.isFinite() || poolPrice.lte(0)) {
      return null;
    }
    const marketPrice = price0.div(price1);
    const symbols = [info0.token!.symbol, info1.token!.symbol];
    return {
      needsConfirm:
        poolPrice.minus(marketPrice).abs().div(marketPrice).toNumber() >
        PRICE_DIFF_CONFIRM_THRESHOLD,
      // Acceptance holds only for the prices it was given on.
      key: [...symbols, poolPrice.toFixed(), marketPrice.toFixed()].join('|'),
      title: t('page.staking.actionModal.poolPriceTitle', {
        token0: symbols[0],
        token1: symbols[1],
        poolPrice: formatPoolPrice(poolPrice),
        marketPrice: formatPoolPrice(marketPrice),
      }),
    };
  })();
  const needsPriceConfirm = !!priceDiff?.needsConfirm;
  const priceAccepted = !!priceDiff && acceptedPrice === priceDiff.key;

  const canSubmit =
    !disabledReason &&
    (deposit
      ? !balanceError &&
        !precisionError.some(Boolean) &&
        (!v3Range ||
          (shown[0] !== '' &&
            shown[1] !== '' &&
            raws.some((raw) => toBigInt(raw) > 0n))) &&
        (isV2
          ? !!v2Quote && v2Quote.amount0 > 0n && v2Quote.amount1 > 0n
          : !!v3Quote && (v3Quote.amount0 > 0n || v3Quote.amount1 > 0n))
      : isV2
        ? !!v2Withdraw
        : !!v3Withdraw);

  const update = (i: Side, value: string) => {
    if (disabled[i]) {
      return;
    }
    setAcceptedPrice(null);
    setSide(i);
    setAmounts((prev) => {
      const next = [...prev];
      next[i] = value;
      if (v3Range && value !== '' && next[i ? 0 : 1] === '') {
        next[i ? 0 : 1] = '0';
      }
      return next;
    });
  };
  const fillMax = (i: Side) => {
    const info = infos[i];
    update(
      i,
      !info
        ? '0'
        : isV2
          ? toInput(
              toBigInt(toRaw(String(info.balance || '0'), info.decimals)),
              info.decimals
            )
          : String(info.balance || '0')
    );
  };

  const buildTx = (evmChainId: number) => {
    const common = {
      pool: pool as unknown as SdkStakingPool,
      from: account.address,
      receiver: account.address,
      evmChainId,
    };
    if (isV2) {
      if (!v2) {
        throw new Error(t('page.staking.actionModal.failedResolveV2Pool'));
      }
      if (deposit) {
        if (!v2Quote) {
          throw new Error('Invalid token amounts');
        }
        return buildUniv2AddLiquidityTx({
          ...common,
          addressBook: [v2.entry],
          amount0Desired: v2Quote.amount0.toString(),
          amount1Desired: v2Quote.amount1.toString(),
          amount0Min: v2Quote.amount0Min.toString(),
          amount1Min: v2Quote.amount1Min.toString(),
          deadline: toDeadline(),
        });
      }
      if (!v2Withdraw) {
        throw new Error(t('page.staking.actionModal.noLpPositionToWithdraw'));
      }
      return buildUniv2RemoveLiquidityTx({
        ...common,
        addressBook: [v2.entry],
        liquidity: v2Withdraw.liquidity.toString(),
        amount0Min: v2Withdraw.amount0Min,
        amount1Min: v2Withdraw.amount1Min,
        deadline: toDeadline(),
      });
    }
    if (!isV3) {
      throw new Error(t('page.staking.actionModal.unsupportedLpPool'));
    }
    if (!v3) {
      throw new Error(t('page.staking.actionModal.failedResolveV3Pool'));
    }
    const nftPosition = nft && {
      tokenId: nft.tokenId,
      position: { token0: nft.token0, token1: nft.token1, fee: nft.fee },
    };
    if (deposit) {
      if (!v3Quote) {
        throw new Error('Invalid token amounts');
      }
      return nftPosition
        ? buildUniv3IncreaseLiquidityTx({
            ...common,
            addressBook: [v3.entry],
            ...nftPosition,
            ...v3Quote.increaseLiquidityParams,
            deadline: toDeadline(),
          })
        : buildUniv3MintTx({
            ...common,
            addressBook: [v3.entry],
            ...v3Quote.mintParams,
            deadline: toDeadline(),
          });
    }
    if (!nftPosition || !v3Withdraw) {
      throw new Error(t('page.staking.actionModal.selectV3PositionToWithdraw'));
    }
    const params = {
      ...common,
      addressBook: [v3.entry],
      ...nftPosition,
      ...v3Withdraw.decreaseLiquidityParams,
      deadline: toDeadline(),
    };
    return buildUniv3DecreaseAndCollectTx(
      burnTokenId
        ? { ...params, burnToken: true, positionLiquidity: nft!.liquidity }
        : params
    );
  };

  const handleSubmit = () => {
    if (!canSubmit || (needsPriceConfirm && !priceAccepted)) {
      return;
    }
    submit(buildTx, (hash) =>
      onSubmitted({
        hash,
        expectedBurnTokenId: burnTokenId,
        univ3Range: v3Range ? quotedRange : undefined,
      })
    );
  };

  const singleAssetTip = disabled[0] || disabled[1];
  const rangeText =
    v3Range && quotedRange
      ? (() => {
          const {
            mode,
            side: rangeSide,
            lowerBps,
            upperBps,
          } = quotedRange as {
            mode?: string;
            side?: string;
          } & StakingUniv3RangeBps;
          const sign = rangeSide === 'token1' ? '-' : '+';
          return mode === 'single-sided'
            ? `${formatBps(lowerBps, sign)} / ${formatBps(upperBps, sign)}`
            : `${formatBps(lowerBps, '-')} / ${formatBps(upperBps, '+')}`;
        })()
      : undefined;
  const receive = [
    v2Withdraw?.amount0 || v3Withdraw?.amount0 || 0n,
    v2Withdraw?.amount1 || v3Withdraw?.amount1 || 0n,
  ];

  const input = (i: Side) => {
    const info = infos[i];
    return (
      <AmountInput
        lp
        value={shown[i]}
        decimals={info?.decimals}
        onChange={(value) => update(i, value)}
        onMax={() => fillMax(i)}
        token={info?.token}
        chain={pool.chain_id}
        balance={formatStakingAmount(info?.balance || '0')}
        usd={usdText(shown[i], info?.price)}
        error={insufficient[i] || precisionError[i]}
        disabled={disabled[i]}
      />
    );
  };

  return (
    <ActionSheet
      title={label}
      height={
        deposit
          ? (singleAssetTip ? 444 : v3Range ? 490 : 460) +
            (needsPriceConfirm ? 24 : 0)
          : 480
      }
      onBack={onCancel}
    >
      {loading ? (
        <div className="min-h-0 flex-[1_1_auto] overflow-y-auto p-20">
          <Skeleton active paragraph={{ rows: 4 }} title={false} />
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-[1_1_auto] overflow-y-auto px-20">
            {deposit ? (
              <>
                {v3Range ? (
                  <div className="pb-24">
                    <div className="mb-12 text-15 font-semibold text-r-neutral-black dark:text-r-neutral-title1">
                      {t('page.staking.actionModal.setPriceRange')}
                    </div>
                    <div className="grid w-[360px] grid-cols-4 gap-8">
                      {RANGE_PRESETS.map((bps) => (
                        <button
                          type="button"
                          key={bps}
                          className={clsx(
                            'h-32 rounded-[4px] text-13 leading-[16px]',
                            rangeBps === bps
                              ? 'bg-r-blue-light1 font-semibold text-r-blue-default'
                              : 'bg-r-neutral-bg2 font-medium text-r-neutral-body dark:bg-r-neutral-card1'
                          )}
                          onClick={() => {
                            setAcceptedPrice(null);
                            setRangeBps(bps);
                          }}
                        >
                          {bps / 100}%
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {/* 400px even when a scrollbar narrows the content, as before. */}
                <div className="-mx-20 flex w-[400px] flex-col">
                  {input(0)}
                  <div className="relative flex h-24 items-center justify-center px-20">
                    <div className="h-1 w-[360px] bg-r-neutral-line" />
                    <span className="absolute left-[188px] top-0 flex h-24 w-24 items-center justify-center rounded-full bg-r-neutral-bg2 text-18 font-medium leading-[20px] text-r-neutral-body dark:bg-r-neutral-card1">
                      +
                    </span>
                  </div>
                  {input(1)}
                </div>
                {singleAssetTip ? (
                  <div className="flex w-[360px] items-start gap-8 rounded-[8px] bg-rb-neutral-bg-gray p-12 text-13 leading-[16px] text-r-neutral-body">
                    <RcIconWarningCC className="mt-2 h-16 w-16 shrink-0" />
                    <span>
                      {t('page.staking.actionModal.singleAssetDepositOnly')}
                    </span>
                  </div>
                ) : null}
                {rangeText ? (
                  <div className="flex items-start justify-between gap-12 text-13 leading-[16px] text-r-neutral-foot">
                    <span>{t('page.staking.actionModal.range')}</span>
                    <span className="text-right text-r-neutral-title1">
                      {rangeText}
                    </span>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <PercentPicker percent={percent} onChange={setPercent} />
                <ReceivePreview>
                  {SIDES.map((i) => {
                    const token = previewTokens[i];
                    if (!token) {
                      return null;
                    }
                    const amount = formatUnits(
                      receive[i].toString(),
                      token.decimals ?? 18
                    );
                    return (
                      <ReceiveRow
                        key={i}
                        token={token}
                        chain={pool.chain_id}
                        amount={`${formatStakingAmount(amount)} ${
                          token.symbol
                        }`}
                        usd={formatStakingUsd(
                          token.price === undefined || token.price === null
                            ? null
                            : new BigNumber(amount)
                                .multipliedBy(token.price)
                                .toNumber()
                        )}
                      />
                    );
                  })}
                </ReceivePreview>
              </>
            )}
          </div>
          <ActionFooter
            lp
            error={disabledReason || balanceError}
            label={label}
            disabled={!canSubmit || (needsPriceConfirm && !priceAccepted)}
            loading={submitting}
            onSubmit={handleSubmit}
          >
            {needsPriceConfirm ? (
              <div
                className="mb-8 flex min-h-16 items-center justify-center gap-8 text-13 leading-[16px] text-r-neutral-body"
                title={priceDiff!.title}
              >
                <button
                  type="button"
                  aria-label={t(
                    'page.staking.actionModal.confirmPoolPriceDifference'
                  )}
                  aria-pressed={priceAccepted}
                  className={clsx(
                    'relative inline-flex h-16 w-16 shrink-0 items-center justify-center rounded-[4px] border p-0',
                    priceAccepted
                      ? 'border-r-blue-default bg-r-blue-default after:h-4 after:w-8 after:border-b-2 after:border-l-2 after:border-r-neutral-title2 after:[transform:rotate(-45deg)_translateY(-1px)]'
                      : 'border-r-neutral-body bg-transparent'
                  )}
                  onClick={() =>
                    setAcceptedPrice(priceAccepted ? null : priceDiff!.key)
                  }
                />
                <span className="min-w-0 truncate">
                  {t('page.staking.actionModal.poolPriceWarning')}
                </span>
              </div>
            ) : null}
          </ActionFooter>
        </>
      )}
    </ActionSheet>
  );
};
