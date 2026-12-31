import { BigNumber } from 'bignumber.js';
import type { PositionSize } from '../../types';

export const calcAssetAmountByNotional = (
  notional: string | number,
  markPrice: string | number,
  szDecimals: number
) => {
  const amount = new BigNumber(notional)
    .div(new BigNumber(markPrice))
    .toFixed(szDecimals, BigNumber.ROUND_DOWN);
  return amount;
};

export const calcAssetNotionalByAmount = (
  amount: string | number,
  markPrice: string | number
) => {
  const notional = new BigNumber(amount)
    .multipliedBy(new BigNumber(markPrice))
    .toFixed(2, BigNumber.ROUND_DOWN);
  return notional;
};

export const calculatePnL = (
  targetPrice: number,
  direction: 'Long' | 'Short',
  size: number,
  markPrice: number
) => {
  const priceDiff =
    direction === 'Long' ? targetPrice - markPrice : markPrice - targetPrice;
  return priceDiff * size;
};

/**
 * Calculate direction-specific amount from percentage and max trade size.
 * Used by containers when placing orders in percentage/slider mode.
 */
export const calcAmountFromPercentage = (
  pct: number,
  directionMax: string | undefined,
  szDecimals: number
): string => {
  if (!directionMax || pct === 0) return '0';
  if (pct === 100) return directionMax;
  const amount = new BigNumber(directionMax)
    .multipliedBy(pct)
    .div(100)
    .toFixed(szDecimals, BigNumber.ROUND_DOWN);
  return Number(amount) > 0 ? amount : '0';
};

/**
 * Whether the typed size exceeds one direction's max trade size.
 *
 * With a position open the closing direction's max includes the closable
 * size, so buy and sell gate on different limits — each button must check
 * its own side. Slider input is exempt: its per-direction size is derived
 * from that side's max and can never exceed it. A max of 0 means "unknown
 * or not tradable" and is left to other gates (e.g. the reduce-only locks).
 */
export const exceedsDirectionMax = (
  positionSize: PositionSize,
  directionMax: string | number | undefined
): boolean => {
  if (positionSize.inputSource === 'slider') return false;
  const max = Number(directionMax || 0);
  return max > 0 && (Number(positionSize.amount) || 0) > max;
};

export function removeTrailingZeros(value: string): string {
  if (!value.includes('.')) return value;

  const normalized = value.replace(/\.?0+$/, '');
  if (normalized === '-0') return '0';
  return normalized;
}

/**
 * Validate amount input based on szDecimals
 * According to Hyperliquid docs: szDecimals determines the lot size precision
 * https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size
 *
 * @param value - The input value to validate
 * @param szDecimals - The size decimals for the asset
 * @returns true if the input is valid, false otherwise
 */
export const validateAmountInput = (
  value: string,
  szDecimals: number
): boolean => {
  // Allow empty string
  if (value === '') return true;

  // Allow single decimal point at the end (user is typing)
  if (value === '.') return false;

  // Check if it's a valid number format
  if (!/^\d*\.?\d*$/.test(value)) return false;

  // If no decimal point, always valid
  if (!value.includes('.')) return true;

  // If ends with decimal point, allow it (user is typing)
  if (value.endsWith('.')) return true;

  // Check decimal places don't exceed szDecimals
  const [, decimalPart] = value.split('.');
  if (decimalPart && decimalPart.length > szDecimals) {
    return false;
  }

  return true;
};

/**
 * Format amount to correct precision based on szDecimals
 * According to Hyperliquid docs: szDecimals determines the lot size precision
 *
 * @param value - The value to format
 * @param szDecimals - The size decimals for the asset
 * @returns Formatted amount string
 */
export const formatAmount = (
  value: string | number,
  szDecimals: number
): string => {
  if (value === '' || value === undefined || value === null) return '';

  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(num) || num === 0) return '';

  // Round down to szDecimals precision
  const formatted = new BigNumber(num).toFixed(
    szDecimals,
    BigNumber.ROUND_DOWN
  );

  // Remove trailing zeros
  return removeTrailingZeros(formatted);
};

/**
 * Validate notional (USD value) input
 * Notional values are typically limited to 2 decimal places
 *
 * @param value - The input value to validate
 * @returns true if the input is valid, false otherwise
 */
export const validateNotionalInput = (value: string): boolean => {
  // Allow empty string
  if (value === '') return true;

  // Check if it's a valid number format
  if (!/^\d*\.?\d*$/.test(value)) return false;

  // If no decimal point, always valid
  if (!value.includes('.')) return true;

  // If ends with decimal point, allow it (user is typing)
  if (value.endsWith('.')) return true;

  // Check decimal places don't exceed 2
  const [, decimalPart] = value.split('.');
  if (decimalPart && decimalPart.length > 2) {
    return false;
  }

  return true;
};

/**
 * Format notional to 2 decimal places
 *
 * @param value - The value to format
 * @returns Formatted notional string
 */
export const formatNotional = (value: string | number): string => {
  if (value === '' || value === undefined || value === null) return '';

  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(num) || num === 0) return '';

  // Round down to 2 decimal places
  const formatted = new BigNumber(num).toFixed(2, BigNumber.ROUND_DOWN);

  // Remove trailing zeros
  return removeTrailingZeros(formatted);
};

/**
 * Calculate maximum totalSize for scale orders based on available balance and leverage
 * @param availableBalance - Available balance in USD
 * @param leverage - Leverage value
 * @param startPrice - Start price for scale orders
 * @param endPrice - End price for scale orders
 * @param numGrids - Number of grid orders
 * @param sizeSkew - Size skew factor (1.0 = equal distribution)
 * @param szDecimals - Size decimals for rounding
 * @returns Maximum totalSize that can be used without exceeding available balance
 */
export const calculateMaxScaleTotalSize = (
  availableBalance: number,
  leverage: number,
  startPrice: string,
  endPrice: string,
  numGrids: number,
  sizeSkew: number,
  szDecimals: number
): string => {
  if (
    !availableBalance ||
    !leverage ||
    !startPrice ||
    !endPrice ||
    numGrids <= 0 ||
    sizeSkew <= 0
  ) {
    return '0';
  }

  const startPriceBN = new BigNumber(startPrice);
  const endPriceBN = new BigNumber(endPrice);
  const numGridsBN = new BigNumber(numGrids);
  const sizeSkewBN = new BigNumber(sizeSkew);
  const availableBalanceBN = new BigNumber(availableBalance);
  const leverageBN = new BigNumber(leverage);

  // Calculate price range and step
  const priceRange = endPriceBN.minus(startPriceBN);
  const priceStep = priceRange.dividedBy(numGridsBN.minus(1));

  // Calculate firstSize and commonSizeDiff coefficients (without totalSize)
  let firstSizeCoeff: BigNumber;
  let commonSizeDiffCoeff: BigNumber;

  if (sizeSkewBN.isEqualTo(1)) {
    // Equal distribution: firstSize = totalSize / numGrids
    firstSizeCoeff = new BigNumber(1).dividedBy(numGridsBN);
    commonSizeDiffCoeff = new BigNumber(0);
  } else {
    // Skewed distribution
    // firstSize = totalSize / [numGrids * (1 + (sizeSkew - 1) / 2)]
    const denominator = numGridsBN.multipliedBy(
      new BigNumber(1).plus(sizeSkewBN.minus(1).dividedBy(2))
    );
    firstSizeCoeff = new BigNumber(1).dividedBy(denominator);

    // commonSizeDiff = (sizeSkew - 1) * firstSize / (numGrids - 1)
    // Since firstSize = totalSize * firstSizeCoeff, we can express commonSizeDiff in terms of totalSize
    commonSizeDiffCoeff = sizeSkewBN
      .minus(1)
      .multipliedBy(firstSizeCoeff)
      .dividedBy(numGridsBN.minus(1));
  }

  // Calculate total margin required per unit of totalSize
  // For each order i: margin_i = (size_i * price_i) / leverage
  // Total margin = Σ(margin_i) = (1/leverage) * Σ(size_i * price_i)
  let totalMarginPerUnitTotalSize = new BigNumber(0);

  for (let i = 0; i < numGrids; i++) {
    const iBN = new BigNumber(i);

    // Price for order i: price_i = startPrice + i * priceStep
    const price = startPriceBN.plus(iBN.multipliedBy(priceStep));

    // Size for order i: size_i = firstSize + i * commonSizeDiff
    // size_i = totalSize * (firstSizeCoeff + i * commonSizeDiffCoeff)
    const sizeCoeff = firstSizeCoeff.plus(
      iBN.multipliedBy(commonSizeDiffCoeff)
    );

    // Margin for order i per unit totalSize: margin_i = sizeCoeff * price / leverage
    const marginPerUnit = sizeCoeff.multipliedBy(price).dividedBy(leverageBN);

    totalMarginPerUnitTotalSize = totalMarginPerUnitTotalSize.plus(
      marginPerUnit
    );
  }

  // Calculate maximum totalSize: totalSize = availableBalance / totalMarginPerUnitTotalSize
  if (totalMarginPerUnitTotalSize.isZero()) {
    return '0';
  }

  const maxTotalSize = availableBalanceBN
    .dividedBy(totalMarginPerUnitTotalSize)
    .toFixed(szDecimals, BigNumber.ROUND_DOWN);

  return maxTotalSize;
};

export function limitMaximum(
  balance: number,
  leverage: number,
  price: number,
  decimals: number,
  closable: number,
  conditional: boolean
) {
  const available =
    balance > 0
      ? Number(
          new BigNumber(balance)
            .times(leverage)
            .times(conditional ? 1 : 0.99)
            .div(price)
            .toFixed(decimals, BigNumber.ROUND_DOWN)
        )
      : 0;
  return (available + closable).toFixed(decimals);
}

export function triggerError(
  isStopLoss: boolean,
  isBuy: boolean,
  trigger: number,
  mid: number
) {
  if (!(mid > 0 && trigger > 0))
    return 'page.perpsPro.tradingPanel.bboPriceUnavailable';
  if (isStopLoss) {
    if (isBuy && trigger <= mid)
      return 'page.perpsPro.tradingPanel.slBuyMustBeHigherThanMidPrice';
    if (!isBuy && trigger >= mid)
      return 'page.perpsPro.tradingPanel.slSellMustBeLowerThanMidPrice';
  } else {
    if (isBuy && trigger >= mid)
      return 'page.perpsPro.tradingPanel.tpBuyMustBeLowerThanMidPrice';
    if (!isBuy && trigger <= mid)
      return 'page.perpsPro.tradingPanel.tpSellMustBeHigherThanMidPrice';
  }
  return '';
}
