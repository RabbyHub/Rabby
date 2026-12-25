import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useClickAway } from 'ahooks';
import BigNumber from 'bignumber.js';
import { RcIconCloseCC } from '@/ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import { formatUsdValue } from '@/ui/utils/number';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';
import type { useSwapExecution } from './useSwapExecution';

function GasSpeed({
  form,
  custom,
  setCustom,
}: {
  form: SwapForm;
  custom?: string;
  setCustom: (value?: string) => void;
}) {
  const { t } = useTranslation();
  const price = new BigNumber(custom || 0).shiftedBy(9);
  const valid =
    price.isInteger() && price.gt(0) && price.lte(Number.MAX_SAFE_INTEGER);
  return (
    <div className="flex items-center gap-8">
      <select
        className="rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input p-6 [color-scheme:dark]"
        aria-label={t('global.gas')}
        disabled={form.savingGas}
        value={custom !== undefined ? 'custom' : form.gasLevel}
        onChange={(e) => {
          const gasLevel = e.target.value;
          if (gasLevel === 'custom') setCustom('');
          else {
            setCustom(undefined);
            form.changeGas({ lastTimeSelect: 'gasLevel', gasLevel });
          }
        }}
      >
        {['slow', 'normal', 'fast', 'custom'].map((level) => (
          <option
            key={level}
            className="bg-term-bg-1 text-term-text-body"
            value={level}
          >
            {t(`page.sendToken.GasSelector.level.${level}`)}
          </option>
        ))}
      </select>
      {custom !== undefined || form.gasLevel === 'custom' ? (
        <>
          <input
            className="w-80 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input p-6"
            inputMode="decimal"
            aria-label="Gwei"
            value={
              custom ??
              new BigNumber(form.gasPrice || 0).shiftedBy(-9).toFixed()
            }
            onChange={(e) => {
              if (/^\d*(\.\d{0,9})?$/.test(e.target.value))
                setCustom(e.target.value);
            }}
          />{' '}
          Gwei
          {custom !== undefined && (
            <button
              className="text-term-brand-default disabled:opacity-40"
              disabled={!valid || form.savingGas}
              onClick={() => {
                form.changeGas({
                  lastTimeSelect: 'gasPrice',
                  gasPrice: price.toNumber(),
                });
                setCustom(undefined);
              }}
            >
              {t('global.Save')}
            </button>
          )}
        </>
      ) : null}
    </div>
  );
}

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
  const { supported, preparing, prepared, frozen, submitting } = execution;
  const [custom, setCustom] = useState<string>();
  const [accepted, setAccepted] = useState<typeof prepared>();
  const buttons = useRef<HTMLDivElement>(null);
  const cancel = () => {
    quotes.cancel();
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
    : quotes.loading || quotes.checking || preparing
    ? 'global.Loading'
    : !selected
    ? 'page.swap.No-available-quote'
    : !quotes.valid
    ? 'page.swap.slippage-tolerance'
    : form.gasError
    ? 'global.failed'
    : prepared?.error;
  const estimate = selected?.preExecResult;
  const waiting = !submitting && reason === 'global.Loading';
  const label = prepared?.mev
    ? t('page.terminal.trade.mevUsePopup')
    : t(reason || 'page.swap.title');
  return (
    <div className="mt-auto flex w-full flex-col items-center gap-12 pt-28 text-center">
      {selected && (
        <div className="flex w-full flex-wrap items-center justify-between gap-8 text-term-caption-2 text-term-text-body">
          <span>
            {t('global.gas')}{' '}
            {prepared?.cost
              ? formatUsdValue(prepared.cost)
              : form.insufficient
              ? '—'
              : estimate?.gasUsd}
          </span>
          <GasSpeed
            form={form}
            custom={custom}
            setCustom={(value) => {
              quotes.cancel();
              setCustom(value);
            }}
          />
        </div>
      )}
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
                if (!e.target.checked) quotes.cancel();
                setAccepted(e.target.checked ? prepared : undefined);
              }}
            />{' '}
            {t('page.swap.understandRisks')}
          </label>
        </div>
      )}
      {frozen && (
        <div className="w-full text-term-caption-1 text-term-text-foot">
          {estimate?.shouldTwoStepApprove &&
            `${t('page.swap.two-step-approve')} · `}
          {estimate?.shouldApproveToken
            ? t('page.swap.approve-tips')
            : t('page.swap.title')}{' '}
          · {selected?.name} · {t('page.swap.slippage-tolerance')} {tolerance}%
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
          aria-busy={waiting || submitting}
          aria-label={waiting ? t('global.Loading') : undefined}
          disabled={
            custom !== undefined ||
            !!reason ||
            !prepared?.request ||
            (!!risks.length && accepted !== prepared)
          }
          className={cn(
            'flex min-w-0 flex-1 items-center justify-center gap-8 break-words px-16 py-8 focus-visible:-outline-offset-2',
            frozen
              ? 'hover:bg-term-brand-default/10'
              : 'bg-term-brand-default disabled:bg-term-brand-disable disabled:text-term-title-1/40'
          )}
          onClick={() => {
            if (!prepared?.request) return;
            if (frozen) execution.confirm(onSubmit);
            else if (Date.now() < quotes.expires)
              quotes.freeze(prepared.request);
            else quotes.refresh();
          }}
        >
          {(waiting || submitting) && (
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
