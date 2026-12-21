import React from 'react';
import { useTranslation } from 'react-i18next';
import { ValuePlaceholder } from '../../../components/ValuePlaceholder';
import IconGift from '@/ui/assets/gift-green.svg';
import { useGasAccountHistory } from '@/ui/views/GasAccount/hooks';
import { formatGasAccountUSDValue } from '@/ui/utils/number';
import { findChainByServerID } from '@/utils/chain';
import { getTxScanLink } from '@/utils';

function PendingAction({
  item,
  deposit,
}: {
  item: { chain_id: string; from_chain_id?: string; tx_id: string };
  deposit: boolean;
}) {
  const { t } = useTranslation();
  // As in the extension, a pending bridge may expose the origin chain only.
  const chainId = item.chain_id || item.from_chain_id;
  const chain = chainId && findChainByServerID(chainId);
  const link =
    deposit && chain && item.tx_id && getTxScanLink(chain.scanLink, item.tx_id);
  const content = (
    <>
      <span className="block font-medium">
        {deposit ? t('page.gasAccount.deposit') : t('page.gasAccount.withdraw')}
      </span>
      <span className="mt-4 block text-term-caption-1 text-term-orange-default">
        {t('page.terminal.gas.pending')}
        {chain && ' · ' + chain.name}
      </span>
    </>
  );
  return link ? (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      className="text-term-title-1 hover:underline"
    >
      {content}
    </a>
  ) : (
    <div>{content}</div>
  );
}

export function PendingRecords() {
  return (
    <div
      aria-busy="true"
      className="h-0 grow overflow-hidden max-[1100px]:h-auto"
    >
      {[0, 1, 2, 3, 4].map((row) => (
        <div
          key={row}
          className="flex h-[56px] items-center justify-between border-b border-solid border-term-line last:border-0"
        >
          <ValuePlaceholder className="w-[108px]" />
          <ValuePlaceholder />
        </div>
      ))}
    </div>
  );
}

export function Records({ onRetry }: { onRetry: () => void }) {
  const { t, i18n } = useTranslation();
  const { txList, loading, loadingMore, ref } = useGasAccountHistory();
  if (loading && !txList) return <PendingRecords />;
  // Only a successful response with empty lists establishes an empty history.
  if (!txList) {
    return (
      <button
        type="button"
        className="py-12 text-term-brand-default"
        onClick={onRetry}
      >
        {t('global.tryAgain')}
      </button>
    );
  }
  const dates = new Intl.DateTimeFormat(i18n.language || 'en', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const rows = [
    ...txList.rechargeList.map((item) => ({
      ...item,
      type: 'recharge',
      pending: true as const,
    })),
    ...txList.withdrawList.map((item) => ({
      ...item,
      type: 'withdraw',
      pending: true as const,
    })),
    ...txList.list.map((item) => ({
      ...item,
      type: item.history_type,
      amount: item.usd_value,
      pending: false as const,
    })),
  ];
  return (
    // Let the form size the grid row. In the stacked layout use the page scroll.
    <div className="-mr-12 h-0 grow overflow-y-auto pr-12 max-[1100px]:mr-0 max-[1100px]:h-auto max-[1100px]:overflow-visible max-[1100px]:pr-0">
      {rows.map((item, index) => {
        const credit = item.type === 'recharge';
        const debit = item.type === 'withdraw' || item.type === 'tx';
        return (
          <div
            key={
              !item.pending && item.id
                ? item.id
                : item.type + ':' + item.tx_id + ':' + index
            }
            className="flex min-h-[56px] items-center justify-between gap-8 border-b border-solid border-term-line py-10 last:border-0"
          >
            {item.pending ? (
              <PendingAction item={item} deposit={credit} />
            ) : (
              <time className="text-term-text-body">
                {Number.isFinite(item.create_at)
                  ? dates.format(item.create_at * 1000)
                  : '—'}
              </time>
            )}
            <span className="flex items-center gap-4 font-medium">
              {!item.pending && item.source === 'gas_account_airdrop' && (
                <img
                  src={IconGift}
                  alt={t('page.staking.portfolio.rewards')}
                  className="h-24 w-24"
                />
              )}
              <span
                className={
                  credit ? 'text-term-green-default' : 'text-term-title-1'
                }
              >
                {Number.isFinite(item.amount)
                  ? (credit ? '+' : debit ? '-' : '') +
                    formatGasAccountUSDValue(item.amount)
                  : '—'}
              </span>
            </span>
          </div>
        );
      })}
      <div className="py-12 text-term-caption-2 text-term-text-foot empty:hidden">
        {loading || loadingMore ? (
          <ValuePlaceholder />
        ) : (
          !rows.length && t('page.gasAccount.history.noHistory')
        )}
      </div>
      <div ref={ref} className="h-[1px]" />
    </div>
  );
}
