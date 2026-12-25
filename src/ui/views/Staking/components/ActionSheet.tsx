import React, { useRef, useState } from 'react';
import { Button, Input } from 'antd';
import type { InputRef } from 'antd';
import BigNumber from 'bignumber.js';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import type { TokenItem } from 'background/service/openapi';

import { Popup, TokenWithChain } from '@/ui/component';
import { AutoSizeAmountInput } from '@/ui/component/AutoSizeAmountInput';
import { ReactComponent as RcIconWalletCC } from '@/ui/assets/swap/wallet-cc.svg';
import { formatUsdValue, useWallet } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import { SwapSlider } from '@/ui/views/Swap/Component/Slider';

import { BackIcon } from '../icons';
import type { StakingToken } from '../types';
import {
  getStakingTokenBalanceAmount,
  normalizeStakingAmountInput,
} from '../utils/format';
import styles from './ActionSheet.module.css';

/** A sheet token's balance and price from the API, falling back to the pool's. */
export const loadSheetToken = async (
  wallet: ReturnType<typeof useWallet>,
  address: string,
  chainId: string,
  token: StakingToken | undefined,
  id: string
) => {
  const api = await wallet.openapi.getToken(address, chainId, id);
  return {
    token: token && { ...token, logo_url: token.logo_url || api?.logo_url },
    decimals: api?.decimals ?? token?.decimals ?? 18,
    balance: getStakingTokenBalanceAmount(api, api?.amount),
    price: api?.price ?? token?.price,
    apiPrice: api?.price,
  };
};

export type SheetToken = Awaited<ReturnType<typeof loadSheetToken>>;

export const usdText = (amount: string, price?: number | null) => {
  const value = new BigNumber(amount || 0).multipliedBy(price || 0);
  return value.isFinite() ? formatUsdValue(value.toString()) : '$0.00';
};

/** TokenWithChain reads only the chain, logo and symbol. */
const TokenIcon = ({
  token,
  chain,
  size,
}: {
  token: StakingToken;
  chain: string;
  size: number;
}) => (
  <TokenWithChain
    width={`${size}px`}
    height={`${size}px`}
    chainSize={size / 2}
    token={
      {
        chain: token.chain_id || chain,
        logo_url: token.logo_url,
        symbol: token.symbol,
        display_symbol: token.symbol,
      } as TokenItem
    }
    hideConer
  />
);

export const ActionSheet = ({
  title,
  height,
  onBack,
  children,
}: {
  title: string;
  height: number;
  onBack: () => void;
  children: React.ReactNode;
}) => {
  const { t } = useTranslation();
  return (
    <Popup
      open
      title={
        <div className="relative flex h-[60px] w-full items-center justify-center">
          <button
            type="button"
            className="absolute left-20 top-20 flex h-20 w-20 items-center justify-center p-0 text-r-neutral-title1"
            onClick={onBack}
            aria-label={t('global.back')}
          >
            <BackIcon />
          </button>
          <span>{title}</span>
        </div>
      }
      onCancel={onBack}
      size={height}
      isSupportDarkMode
      className={styles.sheet}
    >
      <div className="flex h-full w-[400px] flex-col text-r-neutral-title1">
        {children}
      </div>
    </Popup>
  );
};

/**
 * `lp` is the LP sheets' look: a 32px input, wider gaps, a narrower balance,
 * and a row that sits at the top of its padding instead of in the middle.
 * The vault sheet always shows its token cell, 34px tall.
 */
export const AmountInput = ({
  value,
  decimals,
  onChange,
  onMax,
  token,
  chain,
  balance,
  usd,
  error,
  disabled,
  lp,
}: {
  value: string;
  decimals?: number;
  onChange: (value: string) => void;
  onMax: () => void;
  token?: StakingToken;
  chain: string;
  balance: string;
  usd: string;
  error?: boolean;
  disabled?: boolean;
  lp?: boolean;
}) => {
  const { t } = useTranslation();
  const inputRef = useRef<InputRef>(null);

  return (
    <div className={clsx('h-[106px] px-20 py-24', !lp && 'flex items-center')}>
      <div
        className={clsx(
          'flex items-center justify-between',
          lp ? 'gap-12' : 'flex-1',
          disabled && 'opacity-40'
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <AutoSizeAmountInput
            inputRef={inputRef}
            inputValue={value || '0'}
            maxFontSize={32}
            minFontSize={20}
            fontSizeStep={2}
            fontWeight={700}
            className="w-full min-w-0 overflow-hidden"
          >
            {(fontSize) => (
              <Input
                ref={inputRef}
                className={clsx(
                  'w-full rounded-none border-0 bg-transparent p-0 font-bold leading-[38px] shadow-none disabled:cursor-not-allowed disabled:[-webkit-text-fill-color:currentColor]',
                  lp ? 'h-32' : 'h-[38px] placeholder:text-r-neutral-title1',
                  error ? 'text-r-red-default' : 'text-r-neutral-title1'
                )}
                style={{ fontSize }}
                placeholder="0"
                value={value}
                disabled={disabled}
                onChange={(event) => {
                  const next = normalizeStakingAmountInput(
                    event.target.value,
                    decimals
                  );
                  if (next !== null) {
                    onChange(next);
                  }
                }}
              />
            )}
          </AutoSizeAmountInput>
          <div className="text-13 leading-[16px] text-r-neutral-foot">
            {usd}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-8">
          {token || !lp ? (
            <div
              className={clsx(
                'flex items-center gap-4 text-15 font-semibold text-r-neutral-title1',
                !lp && 'h-[34px]'
              )}
            >
              {token ? (
                <TokenIcon token={token} chain={chain} size={32} />
              ) : null}
              <span>{token?.symbol || ''}</span>
            </div>
          ) : null}
          <div
            className={clsx(
              'flex items-center text-13 leading-[16px] text-r-neutral-foot',
              lp ? 'gap-6' : 'gap-4'
            )}
          >
            <RcIconWalletCC viewBox="0 0 16 16" className="h-[14px] w-[14px]" />
            <span
              className={clsx(
                'truncate',
                lp ? 'max-w-[96px]' : 'max-w-[108px]'
              )}
              title={lp ? undefined : balance}
            >
              {balance}
            </span>
            <button
              type="button"
              className="inline-flex h-[18px] items-center justify-center rounded-[4px] bg-r-blue-light1 px-6 py-1 text-12 font-medium text-r-blue-default disabled:cursor-not-allowed"
              disabled={disabled}
              onClick={onMax}
            >
              {t('page.staking.actions.max')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const PercentPicker = ({
  percent,
  onChange,
}: {
  percent: number;
  onChange: (percent: number) => void;
}) => {
  // A preset stays lit until the slider moves, even onto the same value.
  const [preset, setPreset] = useState<number | null>(null);

  return (
    <div className="pb-24 pt-16">
      <div className="flex items-baseline gap-8 text-[32px] font-bold leading-[38px] text-r-neutral-title1">
        <span>{percent}</span>
        <span className="text-r-neutral-foot">%</span>
      </div>
      <SwapSlider
        className={cn(styles.slider, 'mx-0 mb-0 mt-8 w-[360px] px-0 py-14')}
        min={0}
        max={100}
        step={1}
        value={percent}
        tooltip={{ open: false }}
        onChange={(value) => {
          setPreset(null);
          onChange(Number(value));
        }}
      />
      <div className="mt-8 grid grid-cols-4 gap-8">
        {[25, 50, 75, 100].map((item) => (
          <button
            type="button"
            key={item}
            className={clsx(
              'h-32 rounded-[4px] text-13 leading-[16px]',
              preset === item
                ? 'bg-r-blue-light1 text-r-blue-default'
                : 'bg-r-neutral-bg2 text-r-neutral-title1 dark:bg-r-neutral-card1'
            )}
            onClick={() => {
              setPreset(item);
              onChange(item);
            }}
          >
            {item}%
          </button>
        ))}
      </div>
    </div>
  );
};

export const ReceivePreview = ({ children }: { children: React.ReactNode }) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-8">
      <div className="text-15 font-medium text-r-neutral-title1">
        {t('page.staking.actionModal.receive')}
      </div>
      <div
        className={clsx(
          styles.card,
          'flex min-h-[56px] flex-col gap-12 rounded-[8px] p-16'
        )}
      >
        {children}
      </div>
    </div>
  );
};

export const ReceiveRow = ({
  token,
  chain,
  amount,
  usd,
}: {
  token?: StakingToken;
  chain: string;
  amount: string;
  usd: string;
}) => (
  <div className="flex items-center justify-between gap-12 text-13 leading-[16px] text-r-neutral-foot">
    <div className="flex min-w-0 items-center gap-8 text-r-neutral-body">
      {token ? <TokenIcon token={token} chain={chain} size={24} /> : null}
      <span>{amount}</span>
    </div>
    <span>{usd}</span>
  </div>
);

/** `lp` truncates the error to one line and keeps the disabled button light. */
export const ActionFooter = ({
  error,
  label,
  disabled,
  loading,
  onSubmit,
  lp,
  children,
}: {
  error?: string;
  label: string;
  disabled: boolean;
  loading: boolean;
  onSubmit: () => void;
  lp?: boolean;
  children?: React.ReactNode;
}) => (
  <div className="relative shrink-0 px-20 pb-20 pt-24">
    {error ? (
      <div
        className={clsx(
          'absolute left-20 top-0 w-[360px] text-center text-13 leading-[16px] text-r-red-default',
          lp && 'min-h-16 truncate'
        )}
        title={lp ? error : undefined}
      >
        {error}
      </div>
    ) : null}
    {children}
    <Button
      type="primary"
      block
      className={clsx(
        'h-[48px] rounded-[6px] text-15 font-medium',
        lp &&
          'disabled:border-light-r-blue-disable disabled:bg-light-r-blue-disable disabled:text-white'
      )}
      disabled={disabled}
      loading={loading}
      onClick={onSubmit}
    >
      {label}
    </Button>
  </div>
);
