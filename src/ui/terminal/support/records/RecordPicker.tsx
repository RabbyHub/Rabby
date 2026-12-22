import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  SelectorLoading,
  SelectorOption,
  SelectorStatus,
} from '../../components/SelectorDialog';
import { TerminalDialog } from '../../components/TerminalDialog';
import type { RecordOption } from '.';
import { RecordSummary } from './RecordSummary';
import { useApprovalRecords, useRecentRecords } from './useRecords';

const key = 'page.terminal.support.record';
const TABS = ['transactions', 'approvals'] as const;

type ListProps = {
  options?: RecordOption[];
  selectedKey?: string;
  empty: string;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onPick: (option: RecordOption) => void;
};

const RecordList = ({
  options = [],
  selectedKey,
  empty,
  loading,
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
          {options.map((option) => (
            <SelectorOption
              key={option.key}
              selected={option.key === selectedKey}
              onClick={() => onPick(option)}
            >
              <RecordSummary record={option.record} />
            </SelectorOption>
          ))}
        </ul>
      ) : (
        !failed && (
          <div className="py-24">
            <SelectorStatus>{empty}</SelectorStatus>
          </div>
        )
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
      <h3 className={titleClassName}>{t(`${key}.signatures`)}</h3>
      <RecordList
        {...list}
        options={recent.signatures}
        empty={t(`${key}.noSignatures`)}
        loading={recent.loading}
        failed={recent.failed}
        onRetry={recent.retry}
      />
      <h3 className={titleClassName}>{t(`${key}.activeApprovals`)}</h3>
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

/** Where the user picks what a question is about. Nothing is sent from here. */
export const RecordPicker = ({
  address,
  selectedKey,
  onPick,
  onClose,
}: {
  address: string;
  selectedKey?: string;
  onPick: (option: RecordOption) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<typeof TABS[number]>('transactions');
  const recent = useRecentRecords(address);
  const id = useId();

  return (
    <TerminalDialog
      title={t(`${key}.pick`)}
      className="h-[540px]"
      onClose={onClose}
    >
      {(close) => {
        const list = {
          selectedKey,
          onPick: (option: RecordOption) => close(() => onPick(option)),
        };
        return (
          <>
            <div
              role="tablist"
              aria-label={t(`${key}.pick`)}
              className="mx-16 mt-12 grid shrink-0 grid-cols-2 rounded-term-element bg-term-card-bg-small p-4"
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
                  loading={recent.loading}
                  failed={recent.transactionsFailed}
                  onRetry={recent.retry}
                />
              ) : (
                <ApprovalsTab {...list} address={address} recent={recent} />
              )}
            </div>
          </>
        );
      }}
    </TerminalDialog>
  );
};
