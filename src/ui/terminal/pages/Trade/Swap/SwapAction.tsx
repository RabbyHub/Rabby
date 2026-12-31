import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useClickAway } from 'ahooks';
import { RcIconCloseCC } from '@/ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';
import type { useSwapExecution } from './useSwapExecution';

export function SwapAction({
  form,
  quotes,
  execution,
  onSubmit,
}: {
  onSubmit: () => void;
  form: SwapForm;
  quotes: SwapQuotes;
  execution: ReturnType<typeof useSwapExecution>;
}) {
  const { t } = useTranslation();
  const { selected, impact, tolerance, wrap } = quotes;
  const { supported, phase, prepared, action, submitting } = execution;
  const frozen = phase === 'confirming';
  const refreshing = phase === 'refreshing';
  const [accepted, setAccepted] = useState<typeof prepared>();
  const buttons = useRef<HTMLDivElement>(null);
  const cancel = () => {
    execution.cancel();
    setAccepted(undefined);
  };
  useClickAway(
    () => {
      if (frozen) cancel();
    },
    buttons,
    ['mousedown', 'touchstart']
  );
  const risks = [
    !wrap &&
      +tolerance < 0.1 &&
      'page.swap.low-slippage-may-cause-failed-transactions-due-to-high-volatility',
    !wrap &&
      +tolerance > 10 &&
      'page.swap.transaction-might-be-frontrun-because-of-high-slippage-tolerance',
    prepared?.cost &&
      Number(prepared.cost) > (form.chain.id === 1 ? 15 : 5) &&
      'page.swap.Gas-fee-too-high',
    impact?.lte(-5) &&
      'page.swap.selected-offer-differs-greatly-from-current-rate-may-cause-big-losses',
    (form.receive?.is_suspicious ||
      form.receive?.is_scam ||
      form.receive?.low_credit_score) &&
      'page.swap.lowCreditModal.desc',
  ].filter((r): r is string => !!r);
  const reason = !form.amount
    ? 'page.terminal.trade.enter'
    : !form.receive
    ? 'page.swap.select-token'
    : form.insufficient
    ? 'page.swap.insufficient-balance'
    : !supported
    ? 'page.swap.not-supported'
    : phase === 'loading' || phase === 'preparing'
    ? 'global.Loading'
    : refreshing
    ? undefined
    : !selected
    ? 'page.swap.No-available-quote'
    : !quotes.valid
    ? 'page.swap.slippage-tolerance'
    : prepared?.error;
  const showSpinner = submitting || reason === 'global.Loading';
  const label =
    reason === 'page.signTx.BroadcastMode.tips.customRPC'
      ? `${t('page.swap.preferMEV')}: ${t(reason)}`
      : t(reason || action);
  const disabled =
    !!reason || !prepared?.request || (!!risks.length && accepted !== prepared);
  return (
    <div className="mt-auto flex w-full flex-col items-center gap-12 pt-28 text-center">
      {selected && !!risks.length && (
        <div className="w-full text-left text-term-caption-2 text-term-orange-default">
          {risks.map((r) => (
            <p key={r} className="m-0">
              {t(r)}
            </p>
          ))}
          <label>
            <input
              type="checkbox"
              disabled={!prepared?.request}
              checked={!!prepared?.request && accepted === prepared}
              onChange={(e) => {
                if (!e.target.checked) execution.cancel();
                setAccepted(e.target.checked ? prepared : undefined);
              }}
            />{' '}
            {t('page.swap.understandRisks')}
          </label>
        </div>
      )}
      <div
        ref={buttons}
        className={cn(
          'flex min-h-[52px] w-full max-w-[461px] overflow-hidden rounded-term-card text-term-body-16 font-bold text-term-title-1',
          frozen && 'bg-term-brand-default'
        )}
        onKeyDown={(e) => {
          if (frozen && e.key === 'Escape') cancel();
        }}
      >
        <button
          type="button"
          aria-busy={showSpinner || refreshing}
          disabled={disabled}
          className={cn(
            'flex min-w-0 flex-1 items-center justify-center gap-8 break-words px-16 py-8 focus-visible:-outline-offset-2',
            frozen
              ? 'hover:bg-term-brand-default/10'
              : refreshing
              ? 'cursor-wait bg-term-brand-default'
              : 'bg-term-brand-default disabled:bg-term-brand-disable disabled:text-term-title-1/40'
          )}
          onClick={() => execution.advance(onSubmit)}
        >
          {showSpinner && (
            <span
              aria-hidden="true"
              className="size-16 shrink-0 animate-spin rounded-full border-2 border-solid border-current border-t-transparent"
            />
          )}
          {frozen ? t('page.swap.confirm') : label}
        </button>
        {frozen && (
          <>
            <span
              aria-hidden="true"
              className="h-28 w-px self-center bg-term-title-1/20"
            />
            <button
              type="button"
              aria-label={t('global.Cancel')}
              className="grid w-[56px] shrink-0 place-items-center rounded-term-element text-term-title-1 hover:bg-term-bg-1/10 focus-visible:-outline-offset-2"
              onClick={cancel}
            >
              <RcIconCloseCC className="size-16" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
