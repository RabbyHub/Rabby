import React, { useLayoutEffect, useState } from 'react';
import { Button, DrawerProps } from 'antd';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import Popup from '@/ui/component/Popup';
import Checkbox from '@/ui/component/Checkbox';
import { ReactComponent as Warning } from '@/ui/assets/warning-cc.svg';
import { ReactComponent as Arrow } from '@/ui/assets/swap/info-row-arrow-right.svg';

export type QuoteReviewProps = {
  active: boolean;
  insufficient: boolean;
  loading: boolean;
  noQuote: boolean;
  ready: boolean;
  submitting: boolean;
  reviewKey: string;
  actionLabel: string;
  onRetry: () => void;
  renderAction: (inDetail: boolean, riskDisabled: boolean) => React.ReactNode;
  getContainer?: DrawerProps['getContainer'];
};

export function QuoteReview({
  active,
  insufficient,
  loading,
  noQuote,
  ready,
  submitting,
  reviewKey,
  actionLabel,
  onRetry,
  renderAction,
  getContainer,
  warning,
  blocked,
  children,
}: React.PropsWithChildren<
  QuoteReviewProps & {
    warning?: string;
    blocked: boolean;
  }
>) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const [checked, setChecked] = useState(false);
  const title = t('page.swap.priceDetail');
  const available = active && !insufficient && !loading && ready;
  const open = visible && active && !insufficient && !submitting;
  const canReview = available && !submitting;
  const reviewRequired = !!warning || blocked;
  const showReviewAction = canReview && reviewRequired;

  // Refreshing a quote can change the risks without changing the token pair.
  useLayoutEffect(() => {
    setChecked(false);
  }, [open, available, reviewKey, warning, blocked]);
  useLayoutEffect(() => {
    if (!open) setVisible(false);
  }, [open]);

  const status = insufficient ? (
    <span className="text-r-red-default">
      {t('page.swap.insufficient-balance')}
    </span>
  ) : !loading && noQuote && !ready ? (
    <>
      <span className="text-r-red-default">
        {t('page.swap.no-quote-found')}
      </span>
      <button
        type="button"
        className="cursor-pointer text-r-blue-default"
        onClick={onRetry}
      >
        {t('page.swap.retryQuote')}
      </button>
    </>
  ) : null;

  return (
    <>
      {active && !submitting && (status || available) && (
        <div
          className="mx-20 flex min-h-[48px] items-center justify-center gap-8 text-13 text-r-neutral-foot"
          aria-live="polite"
        >
          {status || (
            <button
              type="button"
              className={clsx(
                'flex items-center gap-4 cursor-pointer py-8',
                blocked
                  ? 'text-r-red-default'
                  : warning
                    ? 'text-r-orange-default'
                    : 'hover:text-r-blue-default'
              )}
              onClick={() => setVisible(true)}
            >
              {reviewRequired && <Warning className="w-16 h-16 shrink-0" />}
              {warning || title}
              <Arrow className="w-12 h-12 shrink-0" />
            </button>
          )}
        </div>
      )}
      <div className="fixed z-10 w-full bottom-0 px-20 pb-20 bg-r-neutral-bg-2">
        {/* Disabling a pending first click releases its quote refresh lock. */}
        <div hidden={showReviewAction}>
          {renderAction(
            false,
            open || (active && (!available || reviewRequired))
          )}
        </div>
        {showReviewAction && (
          <Button
            type="primary"
            block
            disabled={open}
            className="h-[48px] rounded-[8px] text-[16px] font-medium"
            onClick={() => setVisible(true)}
          >
            {actionLabel}
          </Button>
        )}
      </div>
      {/* Gas estimation and automatic payment method selection run even while collapsed. */}
      <Popup
        className="borderless"
        closable
        classNames={{ close: 'py-16' }}
        open={open}
        forceRender
        destroyOnHidden={false}
        push={false}
        // Source and fee pickers are sibling portals with the default z-index (1000).
        zIndex={990}
        isNew
        isSupportDarkMode
        getContainer={getContainer}
        size="fit-content"
        styles={{ body: { padding: 0 } }}
        onCancel={() => setVisible(false)}
      >
        <section className="flex max-h-[min(85vh,500px)] flex-col gap-20 px-20 pb-20 pt-14">
          <div className="flex min-h-0 flex-col gap-14">
            <h2 className="text-center text-20 leading-24 font-medium text-r-neutral-title-1">
              {title}
            </h2>
            <div className="min-h-0 overflow-y-auto rounded-[8px] bg-r-neutral-card-1 px-16 py-12 text-12 text-r-neutral-foot">
              {status && (
                <div className="flex justify-center gap-8 pb-12">{status}</div>
              )}
              {active && children}
              {available && warning && !blocked && (
                <div className="mt-16 mb-4 flex justify-center">
                  <Checkbox
                    type="square"
                    checked={checked}
                    onChange={setChecked}
                    width="12px"
                    height="12px"
                    unCheckBackground="transparent"
                    checkBoxClassName={clsx(
                      'shrink-0 rounded-[2px] border border-solid',
                      checked
                        ? 'border-r-blue-default'
                        : 'border-r-neutral-line'
                    )}
                    labelClassName="ml-6 text-r-neutral-body leading-[16px]"
                  >
                    {t('page.swap.acknowledgeAlert')}
                  </Checkbox>
                </div>
              )}
            </div>
          </div>
          <div className="shrink-0">
            {open &&
              renderAction(
                true,
                !available || blocked || (!!warning && !checked)
              )}
          </div>
        </section>
      </Popup>
    </>
  );
}
