import { useWallet } from '@/ui/utils';
import { playSound } from '@/ui/utils/sound';
import { getPerpsSDK, isSelfSignPerpsAccount } from '../../Perps/sdkManager';
import { PERPS_BUILDER_INFO_PRO } from '../../Perps/constants';
import {
  ClearinghouseState,
  CancelOrderParams,
  PlaceOrderParams,
  SLIPPAGE,
} from '@rabby-wallet/hyperliquid-sdk';
import { perpsToast } from '../components/PerpsToast';
import { capturePerpsError } from '../../Perps/sentry';
import { useMemoizedFn } from 'ahooks';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { useTranslation } from 'react-i18next';
import { LimitOrderType, MarginMode } from '../types';
import { removeTrailingZeros } from '../components/TradingPanel/utils';
import BigNumber from 'bignumber.js';
import {
  formatTpOrSlPrice,
  isBuilderFeeNotApprovedError,
} from '../../Perps/utils';
import { SignAction, usePerpsProState } from './usePerpsProState';
import { KEYRING_CLASS } from '@/constant';
import { formatPerpsCoin } from '../utils';
import { usePerpsViewOnlyReason } from '../viewOnly';

const formatTriggerPx = (px?: string) => {
  // avoid '.15' input error from hy validator
  // '.15' -> '0.15'
  return px ? Number(px).toString() : undefined;
};

/** Error strings of the rejected orders in an exchange response's statuses. */
const getOrderStatusErrors = (res: unknown): string[] => {
  const statuses = (res as
    | {
        response?: { data?: { statuses?: unknown } };
      }
    | null
    | undefined)?.response?.data?.statuses;
  if (!Array.isArray(statuses)) return [];
  return statuses.flatMap((s) =>
    typeof s === 'object' && s !== null && (s as { error?: string }).error
      ? [(s as { error: string }).error]
      : []
  );
};

const hasOrderStatuses = (res: unknown): boolean => {
  const statuses = (res as
    | {
        response?: { data?: { statuses?: unknown } };
      }
    | null
    | undefined)?.response?.data?.statuses;
  return Array.isArray(statuses) && statuses.length > 0;
};

export const usePerpsProPosition = () => {
  const currentPerpsAccount = useRabbySelector(
    (state) => state.perps.currentPerpsAccount
  );
  const soundEnabled = useRabbySelector((state) => state.perps.soundEnabled);
  const {
    handleActionApproveStatus,
    needEnableTrading,
    executeSignatures,
  } = usePerpsProState();
  const { t } = useTranslation();
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();
  const viewOnlyReason = usePerpsViewOnlyReason();

  const autoSendNewApproveAgent = useMemoizedFn(async () => {
    try {
      if (
        currentPerpsAccount?.type !== KEYRING_CLASS.PRIVATE_KEY &&
        currentPerpsAccount?.type !== KEYRING_CLASS.MNEMONIC
      ) {
        dispatch.perps.setAccountNeedApproveAgent(true);
        return;
      }

      const sdk = getPerpsSDK();
      const signActions: SignAction = {
        action: sdk.exchange?.prepareApproveAgent(),
        type: 'approveAgent',
        signature: '',
      };

      await executeSignatures([signActions], currentPerpsAccount!);

      const res = await sdk.exchange?.sendApproveAgent({
        action: signActions.action?.message,
        nonce: signActions.action?.nonce || 0,
        signature: signActions.signature,
      });
    } catch (error) {
      console.error('Failed to send new approve agent:', error);
      capturePerpsError('send new approve agent failed', error);
    }
  });

  const judgeIsUserAgentIsExpired = useMemoizedFn(
    async (errorMessage: string) => {
      const masterAddress = currentPerpsAccount?.address;
      if (!masterAddress) {
        return false;
      }
      // self-sign master signs its own orders — there is no agent to expire.
      if (isSelfSignPerpsAccount(currentPerpsAccount?.type)) {
        return false;
      }

      const agentWalletPreference = await wallet.getAgentWalletPreference(
        masterAddress
      );
      const agentAddress = agentWalletPreference?.agentAddress;
      if (agentAddress && errorMessage.includes(agentAddress)) {
        console.warn('handle action agent is expired, logout');
        perpsToast.info({
          title: 'Agent is expired, please try it again',
          // description: 'Agent is expired, please login again',
        });
        autoSendNewApproveAgent();
        return true;
      }
    }
  );

  const playOrderFilledSound = () => {
    if (soundEnabled) {
      playSound('/sounds/order-filled.mp3');
    }
  };

  // Generic error handler wrapper
  const withErrorHandler = useMemoizedFn(
    async <T, P>(
      operation: (params: P) => Promise<T>,
      params: P,
      errorMessage: string
    ): Promise<T | undefined> => {
      // Read-only account: refuse before any approval or signing prompt.
      if (viewOnlyReason) {
        perpsToast.info({ title: viewOnlyReason });
        return;
      }
      try {
        await handleActionApproveStatus();
        return await operation(params);
      } catch (error) {
        const isExpired = await judgeIsUserAgentIsExpired(error?.message || '');
        if (isExpired) {
          return;
        }
        // builder fee not approved yet — flag for re-prompt, skip Sentry.
        if (isBuilderFeeNotApprovedError(error?.message)) {
          dispatch.perps.setAccountNeedApproveBuilderFee(true);
          perpsToast.error({
            title: 'Builder fee not approved',
            description: 'Please try again',
          });
          return;
        }
        console.error('PERPS', errorMessage, error);
        perpsToast.error({
          title: errorMessage,
          description: error?.message?.toString() || 'unknown error',
        });
        capturePerpsError(errorMessage, error, { params });
      }
    }
  );

  const handleOpenMarketOrder = useMemoizedFn(
    async (params: {
      coin: string;
      dex: string;
      isBuy: boolean;
      size: string;
      midPx: string;
      tpTriggerPx?: string;
      slTriggerPx?: string;
      reduceOnly?: boolean;
      slippage?: number;
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const {
            coin,
            dex,
            isBuy,
            size,
            midPx,
            tpTriggerPx,
            slTriggerPx,
            reduceOnly,
            slippage,
          } = p;
          const formattedTpTriggerPx = formatTriggerPx(tpTriggerPx);
          const formattedSlTriggerPx = formatTriggerPx(slTriggerPx);

          const results = await sdk.exchange?.marketOrderOpen({
            coin,
            isBuy,
            size,
            midPx,
            reduceOnly,
            tpTriggerPx: formattedTpTriggerPx,
            slTriggerPx: formattedSlTriggerPx,
            builder: PERPS_BUILDER_INFO_PRO,
            slippage,
          });
          const filled = results?.response?.data?.statuses[0]?.filled;
          if (filled) {
            const { totalSz, avgPx } = filled;

            // Play success sound effect when order is filled
            playOrderFilledSound();

            perpsToast.success({
              title: t('page.perps.toast.orderFilled'),
              description: t('page.perps.toast.openPositionSuccess', {
                direction: isBuy ? 'Long' : 'Short',
                coin: formatPerpsCoin(coin),
                size: totalSz,
                price: avgPx,
              }),
            });
            dispatch.perps.fetchClearinghouseState({ dex });
            return results?.response?.data?.statuses[0]?.filled as {
              totalSz: string;
              avgPx: string;
              oid: number;
            };
          } else {
            const msg = results?.response?.data?.statuses[0]?.error;
            throw new Error(msg || 'open position error');
          }
        },
        params,
        'open position error'
      );
    }
  );

  const handleOpenLimitOrder = useMemoizedFn(
    async (params: {
      coin: string;
      dex: string;
      isBuy: boolean;
      size: string;
      limitPx: string;
      tpTriggerPx?: string;
      slTriggerPx?: string;
      reduceOnly?: boolean;
      orderType?: LimitOrderType;
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const {
            coin,
            dex,
            isBuy,
            size,
            limitPx,
            tpTriggerPx,
            slTriggerPx,
            reduceOnly,
            orderType = 'Gtc',
          } = p;
          const res = await sdk.exchange?.limitOrderOpen({
            coin,
            isBuy,
            size,
            limitPx,
            reduceOnly,
            tpTriggerPx,
            slTriggerPx,
            tif: orderType,
            builder: PERPS_BUILDER_INFO_PRO,
          });
          const resting = res?.response?.data?.statuses[0]?.resting;
          const filled = res?.response?.data?.statuses[0]?.filled;
          if (resting || filled) {
            if (filled) {
              const { totalSz, avgPx } = filled;
              playOrderFilledSound();
              perpsToast.success({
                title: t('page.perps.toast.orderFilled'),
                description: t('page.perps.toast.openPositionSuccess', {
                  direction: isBuy ? 'Bought' : 'Sold',
                  coin: formatPerpsCoin(coin),
                  size: totalSz,
                  price: avgPx,
                }),
              });
            } else {
              perpsToast.success({
                title: t('page.perps.toast.orderPlaced'),
                description: t('page.perps.toast.openLimitOrderSuccess', {
                  direction: isBuy ? 'Long' : 'Short',
                  coin: formatPerpsCoin(coin),
                  size: size,
                  price: limitPx,
                }),
              });
            }
            // Refresh on both resting and filled: isolated limit reserves margin.
            dispatch.perps.fetchClearinghouseState({ dex });
            return resting?.oid || filled?.oid;
          } else {
            const msg = res?.response?.data?.statuses[0]?.error;
            throw new Error(msg || 'open limit order error');
          }
        },
        params,
        'open limit order error'
      );
    }
  );

  const handleOpenTPSlMarketOrder = useMemoizedFn(
    async (params: {
      coin: string;
      isBuy: boolean;
      size: string;
      triggerPx: string;
      reduceOnly: boolean;
      tpsl: 'tp' | 'sl';
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const { coin, isBuy, size, triggerPx, reduceOnly } = p;
          const res = await sdk.exchange?.placeTPSlMarketOrder({
            coin,
            isBuy,
            size,
            triggerPx,
            reduceOnly,
            tpsl: p.tpsl,
            builder: PERPS_BUILDER_INFO_PRO,
          });
          const resting = res?.response?.data?.statuses[0]?.resting;
          if (resting?.oid) {
            perpsToast.success({
              title: t('page.perps.toast.orderPlaced'),
              description: t('page.perps.toast.openTPSlMarketOrderSuccess', {
                tpsl: p.tpsl === 'tp' ? 'Take profit' : 'Stop loss',
                direction: isBuy ? 'Long' : 'Short',
                coin: formatPerpsCoin(coin),
                size: size,
                price: triggerPx,
              }),
            });
            return resting?.oid;
          } else {
            const msg = res?.response?.data?.statuses[0]?.error;
            throw new Error(msg || 'open tp or sl market order error');
          }
        },
        params,
        'open tp or sl market order error'
      );
    }
  );

  const handleOpenTPSlLimitOrder = useMemoizedFn(
    async (params: {
      coin: string;
      isBuy: boolean;
      size: string;
      triggerPx: string;
      reduceOnly: boolean;
      limitPx: string;
      tpsl: 'tp' | 'sl';
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const { coin, isBuy, size, triggerPx, reduceOnly, limitPx } = p;
          const res = await sdk.exchange?.placeTPSlLimitOrder({
            coin,
            isBuy,
            size,
            limitPx,
            reduceOnly,
            triggerPx,
            tpsl: p.tpsl,
            builder: PERPS_BUILDER_INFO_PRO,
          });
          const resting = res?.response?.data?.statuses[0]?.resting;
          if (resting?.oid) {
            perpsToast.success({
              title: t('page.perps.toast.orderPlaced'),
              description: t('page.perps.toast.openTPSlLimitOrderSuccess', {
                tpsl: p.tpsl === 'tp' ? 'Take profit' : 'Stop loss',
                direction: isBuy ? 'Long' : 'Short',
                coin: formatPerpsCoin(coin),
                size: size,
                price: triggerPx,
              }),
            });
            return resting?.oid;
          } else {
            const msg = res?.response?.data?.statuses[0]?.error;
            throw new Error(msg || 'open tp or sl limit order error');
          }
        },
        params,
        'open tp or sl limit order error'
      );
    }
  );

  const handleOpenTWAPOrder = useMemoizedFn(
    async (params: {
      coin: string;
      isBuy: boolean;
      size: string;
      reduceOnly: boolean;
      durationMins: number;
      randomizeDelay: boolean;
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const {
            coin,
            isBuy,
            size,
            reduceOnly,
            durationMins,
            randomizeDelay,
          } = p;
          const res = await sdk.exchange?.placeTwapOrder({
            coin,
            isBuy,
            sz: removeTrailingZeros(size),
            reduceOnly,
            durationMins,
            randomizeDelay,
            // builder: PERPS_BUILDER_INFO_PRO,
            // add builder params is error by hyperliquid backend
          });
          const twapId = res?.response?.data?.status?.running?.twapId;
          if (twapId) {
            perpsToast.success({
              title: t('page.perps.toast.orderPlaced'),
              description: t('page.perps.toast.openTWAPOrderSuccess', {
                direction: isBuy ? 'Long' : 'Short',
                coin: formatPerpsCoin(coin),
                size: size,
              }),
            });
            return twapId;
          } else {
            const msg = res?.response?.data?.error || 'open twap order error';
            throw new Error(msg || 'open twap order error');
          }
        },
        params,
        'open twap order error'
      );
    }
  );

  const handleCancelTWAPOrder = useMemoizedFn(
    async (params: { coin: string; twapId: number }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const { coin, twapId } = p;
          const res = await sdk.exchange?.cancelTwapOrder({ coin, twapId });
          if (res?.response?.data.status === 'success') {
            perpsToast.info({
              title: t('page.perps.toast.terminalTwap'),
              description: t('page.perps.toast.terminalTwapSuccess'),
            });
            return true;
          }
        },
        params,
        'cancel twap order error'
      );
    }
  );

  const calculateScaleOrdersWithSkew = useMemoizedFn(
    ({
      coin,
      szDecimals,
      isBuy,
      totalSize,
      startPrice,
      endPrice,
      numGrids,
      sizeSkew = 1.0,
      reduceOnly = false,
      limitOrderType = 'Gtc',
    }: {
      coin: string;
      szDecimals: number;
      isBuy: boolean;
      totalSize: string;
      startPrice: string;
      endPrice: string;
      numGrids: number;
      sizeSkew: number;
      reduceOnly: boolean;
      limitOrderType: LimitOrderType;
    }) => {
      if (numGrids <= 0) {
        throw new Error('numGrids must be greater than 0');
      }

      if (Number(startPrice) === Number(endPrice)) {
        throw new Error('startPrice and endPrice must be different');
      }

      if (numGrids === 1) {
        return [
          {
            coin,
            isBuy,
            sz: totalSize,
            limitPx: startPrice,
            reduceOnly,
            orderType: {
              limit: {
                tif: limitOrderType,
              },
            },
            builder: PERPS_BUILDER_INFO_PRO,
          },
        ];
      }

      const ordersToSubmit: PlaceOrderParams[] = [];
      const totalSizeBN = new BigNumber(totalSize);
      const startPriceBN = new BigNumber(startPrice);
      const endPriceBN = new BigNumber(endPrice);
      const numGridsBN = new BigNumber(numGrids);
      const sizeSkewBN = new BigNumber(sizeSkew);

      if (totalSizeBN.lte(0)) {
        throw new Error('totalSize must be greater than 0');
      }
      if (startPriceBN.lte(0) || endPriceBN.lte(0)) {
        throw new Error('startPrice and endPrice must be greater than 0');
      }
      if (sizeSkewBN.lte(0)) {
        throw new Error('sizeSkew must be greater than 0');
      }

      // priceRange: priceRange = endPrice - startPrice
      const priceRange = endPriceBN.minus(startPriceBN);
      // priceStep: price_step = priceRange / (numGrids - 1)
      const priceStep = priceRange.dividedBy(numGridsBN.minus(1));

      // firstSize: size_1
      let firstSize: string;
      let commonSizeDiff: string;

      if (sizeSkewBN.isEqualTo(1)) {
        // firstSize: size_1 = totalSize / numGrids
        firstSize = totalSizeBN
          .dividedBy(numGridsBN)
          .toFixed(szDecimals, BigNumber.ROUND_DOWN);
        commonSizeDiff = '0';
      } else {
        // firstSize: size_1 = totalSize / [numGrids * (1 + (sizeSkew - 1) / 2)]
        // arithmetic sequence sum formula: S_N = N * size_1 + N(N-1)/2 * d
        // 且 d = (S - 1) * V_1 / (N - 1)

        // solve size_1:
        // totalSize = N * size_1 + (N*(N-1)/2) * ( (sizeSkew - 1) * size_1 / (N - 1) )
        // totalSize = size_1 * [ N + (sizeSkew - 1) * N / 2 ]
        // totalSize = size_1 * N * [ 1 + (sizeSkew - 1) / 2 ]
        const denominator = numGridsBN.multipliedBy(
          new BigNumber(1).plus(sizeSkewBN.minus(1).dividedBy(2))
        );
        firstSize = totalSizeBN
          .dividedBy(denominator)
          .toFixed(szDecimals, BigNumber.ROUND_DOWN);

        // commonSizeDiff: d = (size_skew - 1) * size_1 / (numGrids - 1)
        const firstSizeBN = new BigNumber(firstSize);
        const numerator = sizeSkewBN.minus(1).multipliedBy(firstSizeBN);
        commonSizeDiff = numerator
          .dividedBy(numGridsBN.minus(1))
          .toFixed(szDecimals, BigNumber.ROUND_DOWN);
      }

      let checkTotalSize = new BigNumber(0);
      const firstSizeBN = new BigNumber(firstSize);
      const commonSizeDiffBN = new BigNumber(commonSizeDiff);

      for (let i = 0; i < numGrids; i++) {
        const iBN = new BigNumber(i);

        // price: price_i = price_1 + i * price_step
        const price = startPriceBN.plus(iBN.multipliedBy(priceStep));

        // size: size_i = size_1 + i * d
        let size: string;

        if (i === numGrids - 1 && !sizeSkewBN.isEqualTo(1)) {
          // if sizeSkew is not 1, the last order size is remaining size
          size = totalSizeBN
            .minus(checkTotalSize)
            .toFixed(szDecimals, BigNumber.ROUND_DOWN);
        } else {
          size = firstSizeBN
            .plus(iBN.multipliedBy(commonSizeDiffBN))
            .toFixed(szDecimals, BigNumber.ROUND_DOWN);
        }

        const order = {
          coin,
          isBuy,
          sz: size,
          limitPx: formatTpOrSlPrice(price.toNumber(), szDecimals),
          reduceOnly,
          orderType: {
            limit: {
              tif: limitOrderType,
            },
          },
          builder: PERPS_BUILDER_INFO_PRO,
        };
        ordersToSubmit.push(order);
        checkTotalSize = checkTotalSize.plus(new BigNumber(order.sz));
      }

      const startSizeBN = new BigNumber(ordersToSubmit[0].sz);
      const endSizeBN = new BigNumber(ordersToSubmit[numGrids - 1].sz);

      return ordersToSubmit;
    }
  );

  const handleOpenScaleOrder = useMemoizedFn(
    async (params: {
      coin: string;
      totalSize: string;
      isBuy: boolean;
      orders: PlaceOrderParams[];
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const { coin, isBuy, totalSize, orders } = p;

          const res = await sdk.exchange?.multiOrder({
            orders,
            grouping: 'na',
            builder: PERPS_BUILDER_INFO_PRO,
          });
          const oid = res?.response?.data?.statuses[0]?.resting?.oid;
          if (oid) {
            perpsToast.success({
              title: t('page.perps.toast.orderPlaced'),
              description: t('page.perps.toast.openScaleOrderSuccess', {
                direction: isBuy ? 'Long' : 'Short',
                coin: formatPerpsCoin(coin),
                size: totalSize,
              }),
            });
            return oid;
          } else {
            const msg =
              res?.response?.data?.statuses[0]?.error ||
              'open scale order error';
            throw new Error(msg || 'open scale order error');
          }
        },
        params,
        'open scale order error'
      );
    }
  );

  const handleCloseWithMarketOrder = useMemoizedFn(
    async (params: {
      coin: string;
      dex: string;
      size: string;
      midPx: string;
      isBuy: boolean;
      reduceOnly?: boolean;
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const { coin, dex, isBuy, midPx, size, reduceOnly } = p;
          const res = await sdk.exchange?.marketOrderClose({
            coin,
            isBuy,
            size,
            midPx: midPx,
            builder: PERPS_BUILDER_INFO_PRO,
            reduceOnly: reduceOnly,
          });

          const filled = res?.response?.data?.statuses[0]?.filled;
          if (filled) {
            const { totalSz, avgPx } = filled;
            playOrderFilledSound();
            perpsToast.success({
              title: t('page.perps.toast.orderFilled'),
              description: t('page.perps.toast.closePositionSuccess', {
                direction: isBuy ? 'Short' : 'Long',
                coin: formatPerpsCoin(coin),
                size: totalSz,
                price: avgPx,
              }),
            });
            dispatch.perps.fetchClearinghouseState({ dex });
            return res?.response?.data?.statuses[0]?.filled as {
              totalSz: string;
              avgPx: string;
              oid: number;
            };
          } else {
            const msg = res?.response?.data?.statuses[0]?.error;
            throw new Error(msg || 'close position error');
          }
        },
        params,
        'close position error'
      );
    }
  );

  const handleCloseAllPositions = useMemoizedFn(
    async (clearinghouseState: ClearinghouseState) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const res = await sdk.exchange?.closeAllPositions(
            p,
            0.08,
            PERPS_BUILDER_INFO_PRO
          );
          if (res?.response?.data?.statuses[0]?.filled) {
            playOrderFilledSound();
            perpsToast.success({
              title: t('page.perps.toast.orderFilled'),
              description: t('page.perps.toast.closeAllPositionsSuccess'),
            });
            // Close-all spans every dex, so refresh the full set.
            dispatch.perps.fetchClearinghouseState();
            return true;
          }
        },
        clearinghouseState,
        'close all positions error'
      );
    }
  );

  const handleUpdateMargin = useMemoizedFn(
    async (
      coin: string,
      dex: string,
      action: 'add' | 'reduce',
      margin: number
    ) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const res = await sdk.exchange?.updateIsolatedMargin({
            coin: p.coin,
            value: p.action === 'add' ? p.margin : -p.margin,
          });

          if (res?.status === 'ok') {
            perpsToast.success({
              title: t('page.perps.toast.marginUpdated'),
              description: t(
                p.action === 'add'
                  ? 'page.perpsDetail.PerpsEditMarginPopup.addMarginSuccess'
                  : 'page.perpsDetail.PerpsEditMarginPopup.reduceMarginSuccess'
              ),
            });
            dispatch.perps.fetchClearinghouseState({ dex: p.dex });
          } else {
            const msg = res?.response?.data?.statuses[0];
            throw new Error(msg || 'Update margin failed');
          }
        },
        { coin, dex, action, margin },
        'Update margin failed'
      );
    }
  );

  const handleUpdateMarginModeLeverage = useMemoizedFn(
    async (
      coin: string,
      leverage: number,
      mode: MarginMode,
      type: 'leverage' | 'marginMode'
    ) => {
      return withErrorHandler(
        async () => {
          const sdk = getPerpsSDK();
          await sdk.exchange?.updateLeverage({
            coin,
            leverage: leverage,
            isCross: mode === MarginMode.CROSS,
          });
          return true;
        },
        { coin, leverage, mode },
        type === 'marginMode'
          ? 'Cannot Change Margin Mode'
          : 'Cannot Change Leverage'
      );
    }
  );

  const handleSetAutoClose = useMemoizedFn(
    async (params: {
      coin: string;
      tpTriggerPx: string;
      slTriggerPx: string;
      direction: 'Long' | 'Short';
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const { coin, tpTriggerPx, slTriggerPx, direction } = params;
          const formattedTpTriggerPx = formatTriggerPx(tpTriggerPx);
          const formattedSlTriggerPx = formatTriggerPx(slTriggerPx);
          const res = await sdk.exchange?.bindTpslByOrderId({
            coin,
            isBuy: direction === 'Long',
            tpTriggerPx: formattedTpTriggerPx,
            slTriggerPx: formattedSlTriggerPx,
            builder: PERPS_BUILDER_INFO_PRO,
          });
          const errors = getOrderStatusErrors(res);
          if (!res || errors.length > 0) {
            throw new Error(errors[0] || 'Set auto close failed');
          }
          perpsToast.success({
            title: t('page.perps.toast.success'),
            description: t('page.perps.toast.setAutoCloseSuccess'),
          });
          return true;
        },
        params,
        'Set auto close failed'
      );
    }
  );

  const handleModifyTpSlOrders = useMemoizedFn(
    async (params: {
      coin: string;
      direction: 'Long' | 'Short';
      tp?: {
        triggerPx: string;
        oid: number;
      };
      sl?: {
        triggerPx: string;
        oid: number;
      };
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const { coin, direction, tp, sl } = params;
          const res = await sdk.exchange?.updateTpslByOrderId({
            coin,
            isBuy: direction === 'Long',
            tp,
            sl,
          });
          const errors = getOrderStatusErrors(res);
          if (hasOrderStatuses(res) && errors.length === 0) {
            return true;
          }
          throw new Error(errors[0] || 'modify auto close failed');
        },
        params,
        'modify auto close failed'
      );
    }
  );

  // Partial TP/SL: reduce-only trigger orders with their own size, placed on
  // the closing side (sell to close a long, buy to close a short). All legs go
  // in one signed batch so a TP + SL pair lands together; each order is the
  // one `placeTPSlMarketOrder` would build (market trigger, SDK slippage).
  // Throws on the first rejected leg like the SDK, even if another landed.
  const handlePlacePartialTpSl = useMemoizedFn(
    async (params: {
      coin: string;
      direction: 'Long' | 'Short';
      szDecimals: number;
      legs: { size: string; triggerPx: string; tpsl: 'tp' | 'sl' }[];
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          const exchange = sdk.exchange;
          if (!exchange) throw new Error('Hyperliquid no exchange client');
          const isBuy = p.direction === 'Short';
          const res = await exchange.multiOrder({
            orders: p.legs.map((leg) => {
              const triggerPx = formatTriggerPx(leg.triggerPx) || '';
              return {
                coin: p.coin,
                isBuy,
                sz: leg.size,
                limitPx: exchange.getSlippagePx(
                  triggerPx,
                  SLIPPAGE,
                  isBuy,
                  p.szDecimals
                ),
                reduceOnly: true,
                orderType: {
                  trigger: { isMarket: true, triggerPx, tpsl: leg.tpsl },
                },
              };
            }),
            builder: PERPS_BUILDER_INFO_PRO,
          });
          const errors = getOrderStatusErrors(res);
          if (!res || errors.length > 0) {
            throw new Error(errors[0] || 'place partial tp/sl failed');
          }
          return true as const;
        },
        params,
        'place partial tp/sl failed'
      );
    }
  );

  // Edits a partial TP/SL in place (one signed modify, no unprotected gap).
  const handleModifyPartialTpSl = useMemoizedFn(
    async (params: {
      coin: string;
      oid: number;
      direction: 'Long' | 'Short';
      size: string;
      triggerPx: string;
      tpsl: 'tp' | 'sl';
      szDecimals: number;
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          if (!sdk.exchange) throw new Error('Hyperliquid no exchange client');
          const isBuy = p.direction === 'Short';
          const triggerPx = formatTriggerPx(p.triggerPx) || '';
          const res = await sdk.exchange.modifyOrder({
            oid: p.oid,
            coin: p.coin,
            isBuy,
            sz: p.size,
            limitPx: sdk.exchange.getSlippagePx(
              triggerPx,
              SLIPPAGE,
              isBuy,
              p.szDecimals
            ),
            reduceOnly: true,
            orderType: {
              trigger: { isMarket: true, triggerPx, tpsl: p.tpsl },
            },
          });
          // A single modify answers `{ type: 'default' }`; a batch answers
          // per-order statuses. An error string means rejected (the SDK http
          // client already throws for err/error/fail statuses).
          const errors = getOrderStatusErrors(res);
          if (errors.length > 0) throw new Error(errors[0]);
          return true as const;
        },
        params,
        'modify partial tp/sl failed'
      );
    }
  );

  const handleStableCoinOrder = useMemoizedFn(
    async (params: {
      coin: 'USDT' | 'USDH' | 'USDE';
      isBuy: boolean;
      size: string;
      limitPx: string;
    }) => {
      return withErrorHandler(
        async (p) => {
          const sdk = getPerpsSDK();
          if (!sdk.exchange) throw new Error('Hyperliquid no exchange client');
          await sdk.exchange.stableCoinOrder(p);
          // Spot balance refresh comes from the existing subscribeToSpotState WS push.
          return true;
        },
        params,
        'stableCoinOrder error'
      );
    }
  );

  const handleCancelOrder = useMemoizedFn(
    async (
      params: CancelOrderParams[],
      options?: {
        successToast?: {
          title: string;
          description?: string;
        };
      }
    ) => {
      return withErrorHandler(
        async () => {
          const sdk = getPerpsSDK();
          const res = await sdk.exchange?.cancelOrder(params);
          if (
            res?.response.data.statuses.every(
              (item) => ((item as unknown) as string) === 'success'
            )
          ) {
            const num = params.length;
            perpsToast.success(
              options?.successToast || {
                title:
                  num > 1
                    ? t('page.perps.toast.ordersCancelled')
                    : t('page.perps.toast.orderCancelled'),
                description:
                  num > 1
                    ? t('page.perps.toast.cancelAllOrderSuccess', {
                        count: num,
                      })
                    : t('page.perps.toast.cancelOrderSuccess'),
              }
            );
            setTimeout(() => {
              dispatch.perps.fetchPositionOpenOrders();
            }, 100);
            return true;
          } else {
            perpsToast.error({
              title: t('page.perps.toast.cancelFailed'),
              description: t('page.perps.toast.cancelOrderError'),
            });
            return false;
          }
        },
        params,
        'cancel error'
      );
    }
  );

  return {
    handleCloseWithMarketOrder,
    handleOpenMarketOrder,
    handleOpenLimitOrder,
    handleOpenTPSlMarketOrder,
    handleOpenTPSlLimitOrder,
    handleOpenTWAPOrder,
    handleCancelTWAPOrder,
    handleOpenScaleOrder,
    calculateScaleOrdersWithSkew,
    handleUpdateMargin,
    handleSetAutoClose,
    handleCloseAllPositions,
    handleModifyTpSlOrders,
    handlePlacePartialTpSl,
    handleModifyPartialTpSl,
    handleUpdateMarginModeLeverage,
    handleCancelOrder,
    handleStableCoinOrder,

    needEnableTrading,
    handleActionApproveStatus,
  };
};
