import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import {
  SelectorLoading,
  SelectorStatus,
} from '../../components/SelectorDialog';
import { iconButtonClassName, noteClassName } from '../classNames';
import type { RecordOption } from '.';
import { RecordSummary } from './RecordSummary';
import { useApprovalRecords, useRecentRecords } from './useRecords';
import styles from './RecordPicker.module.css';

const key = 'page.terminal.support.record';
const TABS = ['transactions', 'approvals'] as const;

type ListProps = {
  options?: RecordOption[];
  selectedKey?: string;
  empty: string;
  loading: boolean;
  /** More may still join the end of the list. */
  more?: boolean;
  failed: boolean;
  onRetry: () => void;
  onPick: (option: RecordOption) => void;
};

const RecordList = ({
  options = [],
  selectedKey,
  empty,
  loading,
  more,
  failed,
  onRetry,
  onPick,
}: ListProps) => {
  const { t } = useTranslation();
  if (loading && !options.length) return <SelectorLoading />;
  return (
    <>
      {failed && (
        <p
          role="alert"
          className="m-0 flex gap-8 px-12 py-8 text-term-caption-1 text-term-text-foot"
        >
          {t(`${key}.failed`)}
          <button
            type="button"
            className="cursor-pointer text-term-blue-default hover:underline focus-visible:underline"
            onClick={onRetry}
          >
            {t('global.tryAgain')}
          </button>
        </p>
      )}
      {options.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
          {options.map((option) => {
            const selected = option.key === selectedKey;
            return (
              <li
                key={option.key}
                aria-current={selected}
                className="relative flex min-h-[52px] items-center gap-12 rounded-term-element px-12 py-8 transition-colors hover:bg-term-card-bg-small aria-[current=true]:bg-term-brand-1 aria-[current=true]:hover:bg-term-brand-2"
              >
                <RecordSummary record={option.record} />
                {/* The button reaches over its whole row, so a click
                    anywhere on the row picks the record too. */}
                <button
                  type="button"
                  className="h-28 shrink-0 cursor-pointer rounded-term-element border-0 bg-term-brand-2 px-12 font-term text-term-caption-1 font-bold text-term-title-1 outline-none after:absolute after:inset-0 after:content-[''] hover:bg-term-brand-disable focus-visible:outline-2 focus-visible:outline-term-brand-default"
                  onClick={() => onPick(option)}
                >
                  {t(selected ? `${key}.chosen` : `${key}.choose`)}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        !failed && (
          <div className="py-24">
            <SelectorStatus>{empty}</SelectorStatus>
          </div>
        )
      )}
      {more && options.length > 0 && (
        <p
          role="status"
          className={cn(
            noteClassName,
            'm-0 px-12 py-8 text-center motion-safe:animate-pulse'
          )}
        >
          {t(`${key}.loadingMore`)}
        </p>
      )}
    </>
  );
};

const titleClassName =
  'm-0 px-12 py-8 text-term-caption-1 font-medium text-term-text-foot';

type TabProps = Pick<ListProps, 'selectedKey' | 'onPick'> & {
  recent: ReturnType<typeof useRecentRecords>;
};

/** Mounted with its tab, so that the networks are asked only when needed. */
const ApprovalsTab = ({
  address,
  recent,
  ...list
}: TabProps & { address: string }) => {
  const { t } = useTranslation();
  const { approvals, loading, failed, retry } = useApprovalRecords(address);
  return (
    <>
      <h4 className={titleClassName}>{t(`${key}.signatures`)}</h4>
      <RecordList
        {...list}
        options={recent.signatures}
        empty={t(`${key}.noSignatures`)}
        loading={recent.loading}
        failed={recent.failed}
        onRetry={recent.retry}
      />
      <h4 className={titleClassName}>{t(`${key}.activeApprovals`)}</h4>
      <RecordList
        {...list}
        options={approvals}
        empty={t(`${key}.noApprovals`)}
        loading={loading}
        failed={failed}
        onRetry={retry}
      />
    </>
  );
};

/**
 * Where the user picks what a question is about: a sheet that rises from
 * the foot of the conversation and covers only it. Nothing is sent from
 * here. A record is picked with its button or with a click on its row;
 * Escape, the close button and a click beside the sheet put it away.
 */
export const RecordPicker = ({
  address,
  selectedKey,
  onClose,
}: {
  address: string;
  selectedKey?: string;
  /** Called once it is put away, with the record that was picked, if any. */
  onClose: (picked?: RecordOption) => void;
}) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<typeof TABS[number]>('transactions');
  const recent = useRecentRecords(address);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const title = t(`${key}.pick`);

  useLayoutEffect(() => {
    document.getElementById(`${id}-${TABS[0]}`)?.focus({ preventScroll: true });
  }, [id]);

  /** Lets the sheet go down before it is taken away. */
  const close = async (picked?: RecordOption) => {
    const root = rootRef.current;
    if (!root || root.dataset.closing) return;
    root.dataset.closing = 'true';
    // With reduced motion there is nothing to wait for.
    await Promise.allSettled(
      root
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished)
    );
    // Taken away meanwhile, as when the wallet locks: nothing is picked.
    if (rootRef.current !== root) return;
    onClose(picked);
  };

  const list = {
    selectedKey,
    onPick: (option: RecordOption) => void close(option),
  };

  return (
    <div
      ref={rootRef}
      className={cn(
        styles.root,
        'absolute inset-0 z-20 flex flex-col justify-end'
      )}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        // Puts the sheet away, and not the conversation around it.
        event.stopPropagation();
        void close();
      }}
    >
      <div
        aria-hidden="true"
        className={cn(styles.scrim, 'absolute inset-0 bg-term-mask')}
        onClick={() => void close()}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          styles.sheet,
          'relative flex h-[78%] flex-col overflow-hidden rounded-t-[16px] border-0 border-t border-solid border-term-line-card-sm bg-term-bg-1'
        )}
      >
        <div className="flex min-h-0 flex-1 flex-col bg-term-card-bg-medium">
          <header className="flex h-[48px] shrink-0 items-center justify-between gap-12 pr-12 pl-16">
            <h3 className="m-0 text-term-body-16 font-bold text-term-title-1">
              {title}
            </h3>
            <button
              type="button"
              aria-label={t('page.terminal.support.close')}
              title={t('page.terminal.support.close')}
              className={iconButtonClassName}
              onClick={() => void close()}
            >
              <RcIconCloseCC className="h-16 w-16" />
            </button>
          </header>
          <div
            role="tablist"
            aria-label={title}
            className="mx-16 grid shrink-0 grid-cols-2 rounded-term-element bg-term-card-bg-small p-4"
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
                return;
              }
              const next = TABS[1 - TABS.indexOf(tab)];
              setTab(next);
              document.getElementById(`${id}-${next}`)?.focus();
            }}
          >
            {TABS.map((item) => (
              <button
                key={item}
                id={`${id}-${item}`}
                type="button"
                role="tab"
                aria-selected={item === tab}
                aria-controls={`${id}-panel`}
                tabIndex={item === tab ? 0 : -1}
                className="h-28 cursor-pointer rounded-[5px] text-term-caption-2 font-medium text-term-text-foot hover:text-term-text-body focus-visible:outline-2 focus-visible:outline-term-brand-default aria-selected:bg-term-tab-active aria-selected:font-bold aria-selected:text-term-bg-1"
                onClick={() => setTab(item)}
              >
                {t(`${key}.${item}`)}
              </button>
            ))}
          </div>
          <div
            id={`${id}-panel`}
            role="tabpanel"
            aria-labelledby={`${id}-${tab}`}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-8 py-8"
          >
            {tab === 'transactions' ? (
              <RecordList
                {...list}
                options={recent.transactions}
                empty={t(`${key}.noTransactions`)}
                // What the wallet sent itself shows at once. The rest is
                // waited for only where there is nothing to show yet.
                loading={recent.loading || recent.loadingMore}
                more={recent.loadingMore}
                failed={recent.transactionsFailed}
                onRetry={recent.retry}
              />
            ) : (
              <ApprovalsTab {...list} address={address} recent={recent} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
