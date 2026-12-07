import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Button, Modal, Skeleton, Tooltip } from 'antd';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { ModalCloseIcon } from '@/ui/views/DesktopProfile/components/TokenDetailModal';
import { SvgIconCross } from 'ui/assets';
import { TokenWithChain } from '@/ui/component';
import { ReactComponent as RcIconArrowRight } from '@/ui/assets/dashboard/settings/icon-right-arrow-cc.svg';
import { ReactComponent as RcIconHistory } from '@/ui/assets/swap/history-cc.svg';
import { RcIconArrowDownCC } from '@/ui/assets/desktop/common';
import { SvgPendingSpin } from '@/ui/assets';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import { formatUsdValue } from '@/ui/utils/number';
import BigNumber from 'bignumber.js';
import { capitalize } from 'lodash';
import {
  ARB_USDC_TOKEN_ID,
  ARB_USDC_TOKEN_ITEM,
} from '@/ui/views/Perps/constants';
import { getTokenSymbol } from '@/ui/utils/token';
import { TokenSelectPopup } from './TokenSelectPopup';
import { ChainSelectPopup } from './ChainSelectPopup';
import { useDepositWithdraw } from './useDepositWithdraw';
import { findChainByServerID } from '@/utils/chain';
import { PopupContainer } from '@/ui/hooks/usePopupContainer';
import { useRabbySelector } from '@/ui/store';
import { HistoryPopup } from './HistoryPopup';
import { ReactComponent as RcIconPending } from '@/ui/assets/perps/IconPending.svg';
import { DepositPending } from './DepositPending';
import { DashedUnderlineText } from '../DashedUnderlineText';
import { ThousandsNativeInput } from '../ThousandsNativeInput';
import { ReactComponent as RcIconInfo } from '@/ui/assets/perps/IconInfo.svg';

export type DepositWithdrawModalType = 'deposit' | 'withdraw';

interface DepositWithdrawModalProps {
  visible: boolean;
  type: DepositWithdrawModalType;
  /** Stack-aware z-index from usePerpsPopupNav. */
  zIndex?: number;
  onCancel: () => void;
}

const PERCENTAGE_OPTIONS = [
  { label: '25%', value: 0.25 },
  { label: '50%', value: 0.5 },
  { label: '75%', value: 0.75 },
  { label: 'Max', value: 1 },
];

export const DepositWithdrawModal: React.FC<DepositWithdrawModalProps> = ({
  visible,
  type,
  zIndex,
  onCancel,
}) => {
  const { t } = useTranslation();
  const [historyVisible, setHistoryVisible] = useState(false);

  // The Modal is destroyOnClose, but this flag lives outside the Modal's
  // children — reset it so a reopen doesn't remount HistoryPopup as open.
  useLayoutEffect(() => {
    if (!visible) {
      setHistoryVisible(false);
    }
  }, [visible]);

  // Get pending history count
  const localLoadingHistory = useRabbySelector(
    (state) => state.perps.localLoadingHistory
  );
  const pendingCount = localLoadingHistory.length;

  const {
    // State
    usdValue,
    setUsdValue,
    selectedToken,
    tokenList,
    tokenListLoading,
    tokenSelectVisible,
    setTokenSelectVisible,
    isPreparingSign,
    isWithdrawLoading,
    quoteLoading,
    bridgeQuote,
    quoteFailed,
    inputRef,

    // Computed
    availableBalance,
    depositMaxUsdValue,
    isDirectDeposit,
    isHypeWithdraw,
    hypeTransferFee,
    hypeGasFeeUsd,
    withdrawMaxBalance,
    estReceiveUsdValue,

    // Two-step deposit (HYPE)
    shouldTwoStep,
    twoStepIsApprove,
    twoStepApprovePending,

    // Actions
    handlePercentageClick,
    handleTokenSelect,
    handleCloseTokenSelect,
    handleDepositClick,
    handleWithdrawClick,
    handleChainSelect,
    selectChainId,
    chainSelectVisible,
    setChainSelectVisible,
    chainTokenItems,
  } = useDepositWithdraw(visible, type, onCancel);

  // Validation
  const amountValidation = useMemo(() => {
    const value = Number(usdValue) || 0;
    if (!usdValue) {
      return { isValid: false, error: null };
    }

    if (type === 'withdraw') {
      if (value > withdrawMaxBalance) {
        return {
          isValid: false,
          error: 'insufficient_balance',
          errorMessage: t('page.perps.insufficientBalance'),
        };
      }
      if (value < 2) {
        return {
          isValid: false,
          error: 'minimum_limit',
          errorMessage: t('page.perps.depositAmountPopup.minimumWithdrawSize'),
        };
      }
      return { isValid: true, error: null };
    } else {
      if (value < 5) {
        return {
          isValid: false,
          error: 'minimum_limit',
          errorMessage: t('page.perps.depositAmountPopup.minimumDepositSize'),
        };
      }
      if (value > depositMaxUsdValue) {
        return {
          isValid: false,
          error: 'insufficient_balance',
          errorMessage: t('page.perps.insufficientBalance'),
        };
      }
      return { isValid: true, error: null };
    }
  }, [usdValue, t, depositMaxUsdValue, withdrawMaxBalance, type]);

  const isValidAmount = amountValidation.isValid;

  const estTimeMinutes = useMemo(() => {
    if (isDirectDeposit) {
      return 1;
    }

    if (bridgeQuote?.duration && bridgeQuote.duration < 60) {
      return 1;
    }

    return bridgeQuote?.duration ? Math.ceil(bridgeQuote.duration / 60) : 2;
  }, [bridgeQuote, isDirectDeposit]);

  const quoteError = useMemo(() => {
    // Show only after a real failure, never during the debounce wait.
    return type === 'deposit' &&
      !isDirectDeposit &&
      isValidAmount &&
      !quoteLoading &&
      quoteFailed
      ? t('page.perps.depositAmountPopup.fetchQuoteFailed')
      : '';
  }, [quoteFailed, quoteLoading, type, isDirectDeposit, t, isValidAmount]);

  return (
    <Modal
      open={visible}
      onCancel={onCancel}
      footer={null}
      width={400}
      centered
      // Remount the whole content (popups included) fresh on every open, so
      // nothing — frozen Drawer motion, stale scroll, half-played leave —
      // can survive a close and bleed into the next open.
      destroyOnHidden
      zIndex={zIndex}
      styles={{
        body: { padding: 0, height: '540px', maxHeight: '540px' },
        mask: {
          zIndex: zIndex ?? 1000,
          backdropFilter: 'blur(8px)',
          backgroundColor: 'rgba(0, 0, 0, 0.3)',
        },
      }}
      // closeIcon={
      //   historyVisible ? null : (
      //     <SvgIconCross className="w-14 fill-current text-r-neutral-title-1" />
      //   )
      // }
      closable={false}
      className="modal-support-darkmode desktop-perps-modal-surface desktop-perps-deposit-withdraw-modal"
      classNames={{
        container: 'desktop-perps-modal-surface-container',
        close: 'desktop-perps-modal-surface-close',
      }}
    >
      <PopupContainer>
        <div className="bg-rb-neutral-bg-0 h-[540px] flex flex-col relative overflow-hidden desktop-perps-deposit-withdraw-content">
          <div className="px-20 pt-16 flex-1 pb-24">
            <div className="pb-12 flex items-center justify-between relative">
              <div
                className="cursor-pointer p-4 -ml-4 text-r-neutral-title-1 hover:text-r-blue-default"
                onClick={() => setHistoryVisible(true)}
              >
                {pendingCount > 0 ? (
                  <DepositPending pendingCount={pendingCount} />
                ) : (
                  <RcIconHistory className="w-20 h-20" />
                )}
              </div>
              <h3 className="text-[20px] font-medium text-r-neutral-title-1 absolute left-1/2 -translate-x-1/2">
                {type === 'deposit'
                  ? t('page.perps.deposit')
                  : t('page.perps.withdraw')}
              </h3>
              <div className="cursor-pointer p-4 -mr-4" onClick={onCancel}>
                <SvgIconCross className="w-14 fill-current text-r-neutral-title-1" />
              </div>
            </div>
            {/* <div className="flex items-center justify-center gap-8 mb-16 relative">
              <div
                className="absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer text-r-neutral-title-1 hover:text-r-blue-default"
                onClick={() => setHistoryVisible(true)}
              >
                {pendingCount > 0 ? (
                  <DepositPending pendingCount={pendingCount} />
                ) : (
                  <RcIconHistory className="w-20 h-20" />
                )}
              </div>

              <h3 className="text-[20px] font-medium text-r-neutral-title-1 text-center">
                {type === 'deposit'
                  ? t('page.perps.deposit')
                  : t('page.perps.withdraw')}
              </h3>
            </div> */}

            {type === 'withdraw' ? (
              <>
                {/* Chain selector */}
                <div className="text-15 text-r-neutral-title-1 font-medium mb-8">
                  {t('page.perps.depositAmountPopup.chain')}
                </div>
                <div
                  onClick={() => setChainSelectVisible(true)}
                  className={clsx(
                    'bg-rb-neutral-bg-2 rounded-[6px] w-full flex items-center justify-between px-16 h-[56px] border border-solid border-transparent mb-24',
                    'hover:border-rabby-blue-default cursor-pointer'
                  )}
                >
                  <div className="flex items-center gap-8">
                    {(() => {
                      const chain = findChainByServerID(selectChainId);
                      return chain?.logo ? (
                        <img
                          src={chain.logo}
                          alt={chain.name}
                          className="w-24 h-24"
                        />
                      ) : null;
                    })()}
                    <div className="text-r-neutral-title-1 font-medium text-15">
                      {findChainByServerID(selectChainId)?.name ||
                        selectChainId}
                    </div>
                  </div>
                  <RcIconArrowDownCC className="text-r-neutral-foot w-16 h-16" />
                </div>

                {/* Amount label + balance */}
                <div className="flex items-center justify-between mb-6">
                  <span className="text-15 text-r-neutral-title-1 font-medium">
                    {t('page.perps.depositAmountPopup.amount')}
                  </span>
                  <div className="text-13 text-r-neutral-foot flex items-center">
                    <span>
                      {t('page.perps.depositAmountPopup.balance')}:
                      {formatUsdValue(withdrawMaxBalance, BigNumber.ROUND_DOWN)}
                    </span>
                    {isHypeWithdraw && Number(hypeTransferFee) > 0 && (
                      <Tooltip
                        classNames={{ root: clsx('rectangle') }}
                        placement="top"
                        title={t(
                          'page.perps.depositAmountPopup.hypeActivationFeeTip',
                          { fee: formatUsdValue(hypeTransferFee) }
                        )}
                      >
                        <RcIconInfo
                          viewBox="0 0 12 12"
                          width={12}
                          height={12}
                          className="text-rabby-neutral-foot ml-4"
                        />
                      </Tooltip>
                    )}
                  </div>
                </div>

                {/* Amount input + token pill */}
                <div className="bg-rb-neutral-bg-2 rounded-[6px] px-16 py-24 mb-6">
                  <div className="flex items-center gap-12">
                    <ThousandsNativeInput
                      ref={inputRef}
                      className={clsx(
                        'flex-1 text-[28px] leading-[34px] font-medium bg-transparent border-none p-0 outline-none focus:outline-none min-w-0',
                        amountValidation.error
                          ? 'text-r-red-default'
                          : 'text-r-neutral-title-1'
                      )}
                      placeholder="0"
                      value={usdValue}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (/^\d*\.?\d*$/.test(value) || value === '') {
                          setUsdValue(value);
                        }
                      }}
                    />
                    <div
                      onClick={() => setTokenSelectVisible(true)}
                      className={clsx(
                        'flex items-center justify-center gap-6 pl-6 pr-8 h-32 rounded-[6px] border border-solid border-transparent',
                        'bg-r-neutral-card-2 cursor-pointer shrink-0',
                        'hover:border-rabby-blue-default hover:text-rb-brand-default'
                      )}
                    >
                      <TokenWithChain
                        token={selectedToken || ARB_USDC_TOKEN_ITEM}
                        hideChainIcon
                        hideConer
                        width="20px"
                        height="20px"
                      />
                      <span className="text-r-neutral-title-1 font-medium text-14">
                        {getTokenSymbol(selectedToken || ARB_USDC_TOKEN_ITEM)}
                      </span>
                      <RcIconArrowDownCC className="text-r-neutral-foot" />
                    </div>
                  </div>
                </div>

                {/* Percent buttons */}
                <div className="flex items-center justify-between gap-6 mb-12">
                  {PERCENTAGE_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      onClick={() => handlePercentageClick(option.value)}
                      className={clsx(
                        'flex-1 h-[36px] flex items-center justify-center rounded-[6px] text-13 font-medium',
                        'bg-rb-neutral-bg-2 border border-solid border-transparent text-rb-neutral-foot',
                        'hover:border-rabby-blue-default hover:text-rb-brand-default'
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>

                {(amountValidation.errorMessage || quoteError) && (
                  <div className="text-13 text-r-red-default mb-8">
                    {amountValidation.errorMessage || quoteError}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="bg-rb-neutral-bg-2 rounded-[6px] px-20 py-20 mb-12">
                  <div className="flex flex-col items-center justify-center">
                    <ThousandsNativeInput
                      ref={inputRef}
                      className={clsx(
                        'text-[32px] font-medium bg-transparent border-none p-0 text-center w-full outline-none focus:outline-none',
                        amountValidation.error
                          ? 'text-r-red-default'
                          : 'text-r-neutral-title-1'
                      )}
                      placeholder="$0"
                      value={usdValue ? `$${usdValue}` : ''}
                      onChange={(e) => {
                        let value = e.target.value;
                        if (value.startsWith('$')) {
                          value = value.slice(1);
                        }
                        if (/^\d*\.?\d*$/.test(value) || value === '') {
                          setUsdValue(value);
                        }
                      }}
                    />
                    <div className="text-13 text-rb-neutral-body mt-8 flex items-center">
                      {t('page.perps.balanceAvailable', {
                        balance: formatUsdValue(
                          depositMaxUsdValue,
                          BigNumber.ROUND_DOWN
                        ),
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-8 mt-16">
                    {PERCENTAGE_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        onClick={() => handlePercentageClick(option.value)}
                        className={clsx(
                          'px-20 h-[36px] flex items-center justify-center rounded-[6px] text-13',
                          'border border-solid border-transparent',
                          'hover:bg-rb-brand-light-1 hover:text-rb-brand-default hover:border-rb-brand-default',
                          'bg-rb-neutral-bg-5 text-rb-neutral-foot'
                        )}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>

                  {(amountValidation.errorMessage || quoteError) && (
                    <div className="text-13 text-r-red-default text-center mt-12">
                      {amountValidation.errorMessage || quoteError}
                    </div>
                  )}
                </div>

                <div
                  onClick={() => {
                    setTokenSelectVisible(true);
                  }}
                  className={clsx(
                    'bg-rb-neutral-bg-2 rounded-[6px] w-full flex items-center justify-between text-13 px-16 h-[48px] border border-solid border-transparent',
                    'hover:border-rabby-blue-default cursor-pointer'
                  )}
                >
                  <div className="text-rb-neutral-body text-13">
                    {t('page.perps.depositAmountPopup.payWith')}
                  </div>
                  <div className="flex items-center">
                    <TokenWithChain
                      token={selectedToken || ARB_USDC_TOKEN_ITEM}
                      hideConer
                      width="20px"
                      height="20px"
                    />
                    <div className="text-r-neutral-title-1 font-medium text-13 ml-4">
                      {getTokenSymbol(selectedToken || ARB_USDC_TOKEN_ITEM)}
                    </div>
                    <ThemeIcon
                      className="icon icon-arrow-right text-r-neutral-title-1 ml-4"
                      src={RcIconArrowRight}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="mt-24 space-y-12">
              {type === 'withdraw' && !amountValidation.errorMessage && (
                <>
                  <div className="flex items-center justify-between text-13">
                    <Tooltip
                      classNames={{ root: clsx('rectangle') }}
                      placement="top"
                      title={t(
                        isHypeWithdraw
                          ? 'page.perps.depositAmountPopup.feeTipTooltipHype'
                          : 'page.perps.depositAmountPopup.feeTipTooltip'
                      )}
                    >
                      <DashedUnderlineText className="text-r-neutral-foot">
                        {t('page.perps.depositAmountPopup.hyperliquidFeeLabel')}
                      </DashedUnderlineText>
                    </Tooltip>
                    <span className="text-rb-neutral-body">
                      {isHypeWithdraw
                        ? `$${new BigNumber(hypeGasFeeUsd)
                            .decimalPlaces(6)
                            .toFixed()}`
                        : '$1'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-13">
                    <span className="text-r-neutral-foot">
                      {t('page.perps.depositAmountPopup.estTimeLabel')}
                    </span>
                    <span className="text-rb-neutral-body">
                      {isHypeWithdraw ? '~2s' : '~5 min'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-13">
                    <span className="text-r-neutral-foot">
                      {t('page.perps.depositAmountPopup.estReceiveLabel')}
                    </span>
                    <span className="text-rb-neutral-body">
                      {usdValue && isValidAmount
                        ? formatUsdValue(
                            isHypeWithdraw
                              ? Math.max(0, Number(usdValue) - hypeGasFeeUsd)
                              : Math.max(0, Number(usdValue) - 1),
                            BigNumber.ROUND_DOWN
                          )
                        : '-'}
                    </span>
                  </div>
                </>
              )}

              {type === 'deposit' && isValidAmount && (
                <>
                  <div className="flex items-center justify-between text-13">
                    {isDirectDeposit || !bridgeQuote?.bridge_id ? (
                      <span className="text-r-neutral-foot">
                        {t('page.perps.depositAmountPopup.estReceiveLabel')}
                      </span>
                    ) : (
                      <Tooltip
                        classNames={{ root: clsx('rectangle') }}
                        placement="top"
                        title={t(
                          'page.perps.depositAmountPopup.estReceiveTooltipNoTimeV2',
                          { name: capitalize(bridgeQuote.bridge_id) }
                        )}
                      >
                        <DashedUnderlineText className="text-r-neutral-foot">
                          {t('page.perps.depositAmountPopup.estReceiveLabel')}
                        </DashedUnderlineText>
                      </Tooltip>
                    )}
                    {quoteLoading ? (
                      <Skeleton.Button
                        active
                        classNames={{
                          root: 'h-[16px] rounded-[3px]',
                          content: 'h-[16px] rounded-[3px]',
                        }}
                        style={{ width: 60 }}
                      />
                    ) : (
                      <span className="text-rb-neutral-body">
                        {quoteError ? '-' : formatUsdValue(estReceiveUsdValue)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-13">
                    <span className="text-r-neutral-foot">
                      {t('page.perps.depositAmountPopup.estTimeLabel')}
                    </span>
                    {quoteLoading ? (
                      <Skeleton.Button
                        active
                        classNames={{
                          root: 'h-[16px] rounded-[3px]',
                          content: 'h-[16px] rounded-[3px]',
                        }}
                        style={{ width: 60 }}
                      />
                    ) : (
                      <span className="text-rb-neutral-body">
                        {quoteError ? '-' : `~${estTimeMinutes} min`}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="border-t border-solid border-rabby-neutral-line px-20 py-16">
            <Button
              loading={
                type === 'deposit'
                  ? isPreparingSign || twoStepApprovePending
                  : isWithdrawLoading
              }
              onClick={
                type === 'deposit' ? handleDepositClick : handleWithdrawClick
              }
              disabled={
                !isValidAmount ||
                Boolean(quoteError) ||
                (type === 'deposit' && quoteLoading) ||
                twoStepApprovePending
              }
              size="large"
              type="primary"
              className="w-full h-[44px] rounded-[6px] text-[14px] font-medium"
            >
              {type === 'deposit'
                ? shouldTwoStep && twoStepIsApprove
                  ? t('page.swap.approve')
                  : t('page.perps.deposit')
                : t('page.perps.withdraw')}
            </Button>
          </div>
        </div>
        <TokenSelectPopup
          visible={tokenSelectVisible}
          onCancel={handleCloseTokenSelect}
          onSelect={handleTokenSelect}
          selectedToken={selectedToken}
          tokenList={tokenList}
          tokenListLoading={tokenListLoading}
          mode={type}
          withdrawItems={chainTokenItems}
        />

        <ChainSelectPopup
          visible={chainSelectVisible}
          onCancel={() => setChainSelectVisible(false)}
          onSelect={handleChainSelect}
          selected={selectChainId}
        />

        <HistoryPopup
          visible={historyVisible}
          onClose={() => setHistoryVisible(false)}
        />
      </PopupContainer>
    </Modal>
  );
};

export default DepositWithdrawModal;
