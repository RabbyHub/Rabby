import React, { useEffect, useMemo, useState } from 'react';
import { Tooltip } from 'antd';
import { PositionSize, SizeDisplayUnit } from '../../../types';
import { DesktopPerpsSliderV2 } from '../../DesktopPerpsSliderV2';
import { useMemoizedFn } from 'ahooks';
import BigNumber from 'bignumber.js';
import {
  calcAssetAmountByNotional,
  calcAssetNotionalByAmount,
  validateAmountInput,
  validateNotionalInput,
} from '../utils';
import { DesktopPerpsInputV2 } from '../../DesktopPerpsInputV2';
import { formatPerpsCoin } from '../../../utils';
import { useTranslation } from 'react-i18next';
import { PerpsDropdown } from './PerpsDropdown';
import { ReactComponent as RcIconSwitchCC } from '@/ui/assets/swap/switch-cc.svg';
import { useRabbySelector } from '@/ui/store';
import { splitNumberByStep } from '@/ui/utils';
import type { PerpsQuoteAsset } from '@/ui/views/Perps/constants';

const PRESET_POINTS = [0, 25, 50, 75, 100];

const SLIDER_MARKS = PRESET_POINTS.reduce((acc, point) => {
  acc[point] = ' '; // Show only the handle, no labels
  return acc;
}, {} as Record<number, string>);

interface PositionSizeInputAndSliderV2Props {
  price: number | string;
  maxBuyTradeSize: string | undefined;
  maxSellTradeSize: string | undefined;
  positionSize: PositionSize;
  setPositionSize: (positionSize: PositionSize) => void;
  percentage: number;
  setPercentage: (percentage: number) => void;
  baseAsset: string;
  quoteAsset: PerpsQuoteAsset;
  szDecimals: number;
  sizeDisplayUnit: SizeDisplayUnit;
  onUnitChange: (unit: SizeDisplayUnit) => void;
  reduceOnly?: boolean;
}

export const PositionSizeInputAndSliderV2: React.FC<PositionSizeInputAndSliderV2Props> = ({
  price,
  maxBuyTradeSize,
  maxSellTradeSize,
  positionSize,
  setPositionSize,
  percentage,
  setPercentage,
  baseAsset,
  quoteAsset,
  szDecimals,
  sizeDisplayUnit,
  onUnitChange,
  reduceOnly,
}) => {
  const { t } = useTranslation();
  const currentPerpsAccount = useRabbySelector(
    (state) => state.perps.currentPerpsAccount
  );

  // Raw input text — numeric only, "50%" is a slider placeholder
  const [inputText, setInputText] = React.useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [isSliderMode, setIsSliderMode] = useState(false);

  // Use the larger of buy/sell max as reference for positionSize.amount (for basic validation like min order size)
  // Each direction's actual amount is calculated separately in preview and at order time
  const referenceMaxTradeSize = useMemo(() => {
    const buy = Number(maxBuyTradeSize || 0);
    const sell = Number(maxSellTradeSize || 0);
    if (buy >= sell) return maxBuyTradeSize || '0';
    return maxSellTradeSize || '0';
  }, [maxBuyTradeSize, maxSellTradeSize]);

  // --- Calculate positionSize from percentage ---
  const calcPositionFromPercentage = useMemoizedFn((pct: number) => {
    if (!price || pct === 0) {
      setPositionSize({
        amount: '',
        notionalValue: '',
        inputSource: 'slider',
      });
      return;
    }

    if (pct === 100 && referenceMaxTradeSize) {
      const notional = calcAssetNotionalByAmount(referenceMaxTradeSize, price);
      setPositionSize({
        amount: referenceMaxTradeSize,
        notionalValue: notional,
        inputSource: 'slider',
      });
      return;
    }

    const orderSize = new BigNumber(referenceMaxTradeSize || 0)
      .multipliedBy(pct)
      .div(100);
    const notionalValue = orderSize
      .multipliedBy(new BigNumber(price))
      .toNumber();

    if (notionalValue === 0) {
      setPositionSize({
        amount: '',
        notionalValue: '',
        inputSource: 'slider',
      });
      return;
    }

    let amount = calcAssetAmountByNotional(notionalValue, price, szDecimals);
    let newNotionalValue = calcAssetNotionalByAmount(amount, price);
    if (
      referenceMaxTradeSize &&
      Number(amount) > Number(referenceMaxTradeSize)
    ) {
      amount = referenceMaxTradeSize;
      newNotionalValue = calcAssetNotionalByAmount(
        referenceMaxTradeSize,
        price
      );
    }
    setPositionSize({
      amount,
      notionalValue: newNotionalValue,
      inputSource: 'slider',
    });
  });

  // --- Slider drag → enter slider mode with percentage placeholder ---
  const handleSliderChange = useMemoizedFn((newPercentage: number) => {
    setPercentage(newPercentage);
    setIsSliderMode(true);
    setInputText(newPercentage > 0 ? `${newPercentage}%` : '');
    calcPositionFromPercentage(newPercentage);
  });

  // --- Numeric: amount input (slider does NOT sync) ---
  const handleAmountInput = useMemoizedFn((amount: string) => {
    if (!price) {
      setPositionSize({
        amount,
        notionalValue: '',
        inputSource: 'amount',
      });
      return;
    }
    const notionalValue = new BigNumber(amount).multipliedBy(price);
    const notionalStr = notionalValue.gt(0)
      ? notionalValue.toFixed(2, BigNumber.ROUND_DOWN)
      : '';
    setPositionSize({
      amount,
      notionalValue: notionalStr,
      inputSource: 'amount',
    });
  });

  // --- Numeric: notional input (slider does NOT sync) ---
  const handleNotionalInput = useMemoizedFn((notional: string) => {
    if (!price) {
      setPositionSize({
        amount: '',
        notionalValue: notional,
        inputSource: 'notional',
      });
      return;
    }
    const amount = notional
      ? calcAssetAmountByNotional(notional, price, szDecimals)
      : '';
    setPositionSize({
      amount,
      notionalValue: notional,
      inputSource: 'notional',
    });
  });

  // --- Input onChange: numeric only, no special chars allowed ---
  const handleInputChange = useMemoizedFn(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;

      // Allow empty input
      if (raw === '') {
        if (isSliderMode) {
          setIsSliderMode(false);
          setPercentage(0);
        }
        setInputText('');
        setPositionSize({
          amount: '',
          notionalValue: '',
          inputSource: sizeDisplayUnit === 'base' ? 'amount' : 'notional',
        });
        return;
      }

      // Validate: only accept numeric input
      const isValid =
        sizeDisplayUnit === 'base'
          ? validateAmountInput(raw, szDecimals)
          : validateNotionalInput(raw);
      if (!isValid) return; // Reject non-numeric input (including "%")

      // Exit slider mode on valid manual input
      if (isSliderMode) {
        setIsSliderMode(false);
        setPercentage(0);
      }

      setInputText(raw);
      if (sizeDisplayUnit === 'base') {
        handleAmountInput(raw);
      } else {
        handleNotionalInput(raw);
      }
    }
  );

  // Sync inputText when positionSize changes externally (e.g., reset)
  useEffect(() => {
    // If positionSize was reset to empty, clear slider mode too
    if (isSliderMode && !positionSize.amount && !positionSize.notionalValue) {
      setIsSliderMode(false);
      setInputText('');
      return;
    }
    if (isSliderMode) return; // slider mode manages inputText itself
    const val =
      sizeDisplayUnit === 'base'
        ? positionSize.amount
        : positionSize.notionalValue;
    if (val !== inputText) {
      setInputText(val || '');
    }
  }, [positionSize.amount, positionSize.notionalValue, sizeDisplayUnit]);

  // Recalculate when price changes
  useEffect(() => {
    if (positionSize.inputSource === 'slider' && positionSize.amount && price) {
      calcPositionFromPercentage(percentage);
    } else if (
      positionSize.inputSource === 'notional' &&
      positionSize.notionalValue
    ) {
      handleNotionalInput(positionSize.notionalValue);
    } else if (positionSize.inputSource === 'amount' && positionSize.amount) {
      handleAmountInput(positionSize.amount);
    }
  }, [price, referenceMaxTradeSize]);

  // Calculate direction-specific amount from percentage
  const calcDirectionAmount = useMemoizedFn(
    (dirMax: string | undefined, pct: number): string => {
      if (!dirMax || !price || pct === 0) return '0';
      if (pct === 100) return dirMax;
      const amount = new BigNumber(dirMax)
        .multipliedBy(pct)
        .div(100)
        .toFixed(szDecimals, BigNumber.ROUND_DOWN);
      return Number(amount) > 0 ? amount : '0';
    }
  );

  // Preview: show separate buy/sell amounts
  const { buyPreview, sellPreview } = useMemo(() => {
    const unit =
      sizeDisplayUnit === 'usd' ? quoteAsset : formatPerpsCoin(baseAsset);

    if (isSliderMode || positionSize.inputSource === 'slider') {
      // Percentage mode: each direction has its own amount
      const buyAmt = calcDirectionAmount(maxBuyTradeSize, percentage);
      const sellAmt = calcDirectionAmount(maxSellTradeSize, percentage);

      if (sizeDisplayUnit === 'usd') {
        const buyNotional =
          Number(buyAmt) > 0 ? calcAssetNotionalByAmount(buyAmt, price) : '0';
        const sellNotional =
          Number(sellAmt) > 0 ? calcAssetNotionalByAmount(sellAmt, price) : '0';
        return {
          buyPreview: `${splitNumberByStep(buyNotional)} ${unit}`,
          sellPreview: `${splitNumberByStep(sellNotional)} ${unit}`,
        };
      }
      return {
        buyPreview: `${splitNumberByStep(buyAmt)} ${unit}`,
        sellPreview: `${splitNumberByStep(sellAmt)} ${unit}`,
      };
    }

    // Numeric mode: both directions show the same value
    if (sizeDisplayUnit === 'usd') {
      // USD mode: convert input USD → size (rounded) → size * price = actual USD
      const actualNotional =
        positionSize.amount && Number(price)
          ? calcAssetNotionalByAmount(positionSize.amount, price)
          : '0';
      const display = `${splitNumberByStep(actualNotional)} ${unit}`;
      return { buyPreview: display, sellPreview: display };
    }
    const display = `${splitNumberByStep(positionSize.amount || '0')} ${unit}`;
    return { buyPreview: display, sellPreview: display };
  }, [
    quoteAsset,
    isSliderMode,
    positionSize.inputSource,
    positionSize.amount,
    positionSize.notionalValue,
    percentage,
    maxBuyTradeSize,
    maxSellTradeSize,
    sizeDisplayUnit,
    baseAsset,
    price,
    szDecimals,
    calcDirectionAmount,
  ]);

  const unitLabel = useMemo(
    () =>
      sizeDisplayUnit === 'base' ? formatPerpsCoin(baseAsset) : quoteAsset,
    [sizeDisplayUnit, baseAsset, quoteAsset]
  );

  // Tooltip: show equivalent amount in the other unit when focused
  const tooltipContent = useMemo(() => {
    if (!positionSize.amount || !price) return null;
    if (sizeDisplayUnit === 'base') {
      return null;
    }
    // Input is in USDC → tooltip shows base equivalent
    const coin = formatPerpsCoin(baseAsset);
    return `≈ ${splitNumberByStep(positionSize.amount)} ${coin}`;
  }, [positionSize.amount, sizeDisplayUnit, baseAsset, price]);

  const showTooltip = isFocused && !!tooltipContent;

  // Focus: exit slider mode, clear to empty for fresh input
  const handleFocus = useMemoizedFn(() => {
    setIsFocused(true);
    if (isSliderMode) {
      setIsSliderMode(false);
      setPercentage(0);
      setInputText('');
      setPositionSize({
        amount: '',
        notionalValue: '',
        inputSource: sizeDisplayUnit === 'base' ? 'amount' : 'notional',
      });
    }
  });

  // Reset slider mode when coin changes
  useEffect(() => {
    if (currentPerpsAccount?.address && baseAsset) {
      setIsSliderMode(false);
      setInputText('');
    }
  }, [baseAsset, currentPerpsAccount?.address]);

  const handleChangeUnit = useMemoizedFn(() => {
    const newUnit = sizeDisplayUnit === 'base' ? 'usd' : 'base';
    onUnitChange(newUnit);
  });

  return (
    <div className="w-full gap-[6px] flex flex-col">
      {/* Size label */}
      <div className="flex items-center justify-between">
        <span className="text-rb-neutral-secondary text-[12px] leading-[14px]">
          {t('page.perpsPro.tradingPanel.size')}
        </span>
      </div>

      <Tooltip
        open={showTooltip}
        placement="topLeft"
        classNames={{ root: 'rectangle' }}
        title={tooltipContent}
      >
        {/* Input: accepts "1.5" (numeric) or "50%" (percent) */}
        <div className="flex">
          <DesktopPerpsInputV2
            className={isSliderMode && percentage > 0 ? 'slider-active' : ''}
            value={inputText}
            onChange={handleInputChange}
            onFocus={handleFocus}
            onBlur={() => setIsFocused(false)}
            suffix={
              <div
                className="text-15 text-rb-neutral-title-1 px-[8px] h-[28px] flex items-center gap-[6px] cursor-pointer whitespace-nowrap bg-rb-neutral-line rounded-[6px]"
                onClick={handleChangeUnit}
              >
                {unitLabel}
                <RcIconSwitchCC className="text-r-neutral-foot w-[12px] h-[12px]" />
              </div>
            }
          />
        </div>
      </Tooltip>

      {/* Slider — always shows percentage, syncs when input is "XX%" */}
      <div className="px-[4px]">
        <DesktopPerpsSliderV2
          min={0}
          max={100}
          value={percentage}
          onChange={handleSliderChange}
          step={1}
          marks={SLIDER_MARKS}
          showTooltip
          tooltip={{ formatter: (v) => `${v}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-[8px] gap-y-[4px] text-12">
        <div className="flex items-center gap-[4px]">
          <span className="text-rb-neutral-secondary">
            {t('page.perpsPro.tradingPanel.Buy')}
          </span>
          <span className="text-rb-neutral-body">{buyPreview}</span>
        </div>
        <div className="flex items-center gap-[4px]">
          <span className="text-rb-neutral-secondary">
            {t('page.perpsPro.tradingPanel.Sell')}
          </span>
          <span className="text-rb-neutral-body">{sellPreview}</span>
        </div>
      </div>
    </div>
  );
};
