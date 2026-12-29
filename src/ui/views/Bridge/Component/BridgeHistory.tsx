import { Popup } from '@/ui/component';
import { mergeBridgeSourceStatus } from '../utils/remoteFromTx';
import React, { forwardRef, useEffect, useState } from 'react';
import { useBridgeHistory } from '../hooks';
import { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import {
  formatAmount,
  getUiType,
  openInTab,
  sinceTime,
  useWallet,
} from '@/ui/utils';
import IconUnknown from 'ui/assets/token-default.svg';
import { ReactComponent as RCIconCCEmpty } from 'ui/assets/bridge/empty-cc.svg';
import { ReactComponent as RcIconRouteArrow } from 'ui/assets/bridge/IconRouteArrowCC.svg';
import { ReactComponent as RcIconHistoryChainArrow } from 'ui/assets/bridge/IconHistoryChainArrow.svg';
import { ReactComponent as RcIconCopyCC } from 'ui/assets/icon-copy-cc.svg';
import clsx from 'clsx';
import SkeletonInput from 'antd/es/skeleton/Input';
import { DrawerProps, message } from 'antd';
import { useTranslation } from 'react-i18next';
import { findChain } from '@/utils/chain';
import { BridgeHistory } from '@/background/service/openapi';
import type { BridgeTxHistoryItem } from '@/background/service/transactionHistory';
import { useRabbySelector } from '@/ui/store';
import { copyTextToClipboard } from '@/ui/utils/clipboard';
import { getTokenSymbol } from '@/ui/utils/token';
import {
  BridgeHistoryStatus,
  BridgeHistoryTokenSymbol,
} from './BridgeHistoryStatus';
import {
  bridgeHistoryStatusKey,
  findLocalBridgeTx,
} from '../utils/historyRefresh';

const isTab = getUiType().isTab;
const HISTORY_SIDE_INLINE_MAX_LENGTH = 11;

const getHistorySideLevel = (
  token?: TokenItem,
  amount?: number,
  approx = false
) => {
  if (Math.abs(amount || 0) > 100000) return 3;
  const amountText = `${approx ? '≈' : ''}${formatAmount(amount || 0)}`;
  const symbol = token ? getTokenSymbol(token) : '';
  return amountText.length + symbol.length > HISTORY_SIDE_INLINE_MAX_LENGTH
    ? 2
    : 1;
};

const HistoryToken = ({
  token,
  compact = false,
}: {
  token?: TokenItem;
  compact?: boolean;
}) => {
  const chain = findChain({ serverId: token?.chain });
  const size = compact ? 28 : 32;
  const sizeClass = compact ? 'h-[28px] w-[28px]' : 'h-[32px] w-[32px]';
  return (
    <div className={clsx('relative shrink-0 leading-[0]', sizeClass)}>
      <img
        className={clsx('block rounded-full object-cover', sizeClass)}
        src={token?.logo_url}
        width={size}
        height={size}
        alt=""
      />
      <img
        className="absolute bottom-[-4px] right-[-4px] block h-[16px] w-[16px] rounded-full object-cover"
        src={chain?.logo}
        width={16}
        height={16}
        alt=""
      />
    </div>
  );
};

const shortTxId = (txId: string) =>
  txId.length > 12 ? `${txId.slice(0, 6)}…${txId.slice(-4)}` : txId;

const TxHashActions = ({
  txId,
  onOpen,
}: {
  txId: string;
  onOpen: () => void;
}) => {
  const { t } = useTranslation();
  if (!txId) return null;
  return (
    <>
      <button
        type="button"
        className="shrink-0 bg-transparent p-0 text-[12px] leading-[normal] text-r-neutral-body underline"
        onClick={onOpen}
      >
        {shortTxId(txId)}
      </button>
      <button
        type="button"
        className="inline-flex h-14 w-14 shrink-0 items-center justify-center bg-transparent p-0 text-r-neutral-foot"
        onClick={async (event) => {
          event.stopPropagation();
          if (await copyTextToClipboard(txId)) {
            message.success(t('global.copied'));
          }
        }}
      >
        <RcIconCopyCC className="block [&_path]:stroke-[0.875]" />
      </button>
    </>
  );
};

const MiniTokenAmount = ({
  token,
  amount,
  sign,
  tone,
  approx = false,
}: {
  token?: TokenItem;
  amount?: number;
  sign: '+' | '-';
  tone: string;
  approx?: boolean;
}) => {
  const chain = findChain({ serverId: token?.chain });
  return (
    <div className="flex items-center gap-[8px]">
      <div className="relative h-[16px] w-[16px] shrink-0 leading-[0]">
        <img
          className="block h-[16px] w-[16px] rounded-full object-cover"
          src={token?.logo_url || IconUnknown}
          width={16}
          height={16}
          alt=""
        />
        <img
          className="absolute bottom-[-2px] right-[-2px] block h-[8px] w-[8px] rounded-full object-cover"
          src={chain?.logo}
          width={8}
          height={8}
          alt=""
        />
      </div>
      <div
        className={clsx(
          'flex gap-[2px] whitespace-nowrap text-[12px] font-normal leading-[normal] items-center',
          tone
        )}
      >
        <span>{sign}</span>
        <span>
          {approx ? '≈' : ''}
          {formatAmount(amount || 0)}
        </span>
        <BridgeHistoryTokenSymbol token={token} />
      </div>
    </div>
  );
};

const GeneralHistoryBody = ({
  data,
  timeLabel,
  txId,
  payAmount,
  receiveAmount,
  receiveToken,
  receiving,
  sourceFailed,
  onOpen,
}: {
  data: BridgeHistory;
  timeLabel: string;
  txId: string;
  payAmount?: number;
  receiveAmount?: number;
  receiveToken?: TokenItem;
  receiving: boolean;
  sourceFailed: boolean;
  onOpen: () => void;
}) => {
  const { t } = useTranslation();
  const fromChain = findChain({ serverId: data.from_token?.chain });
  const toChain = findChain({ serverId: data.to_token?.chain });
  const sentAmount = receiving ? payAmount : data.actual?.pay_token_amount;
  const receivedAmount = receiving
    ? receiveAmount
    : data.actual?.receive_token_amount;
  const receivedToken = receiving ? receiveToken : data.to_actual_token;
  const hasSent =
    receiving ||
    (!sourceFailed && !!data.from_token?.id && (sentAmount ?? 0) > 0);
  const hasReceived =
    receiving ||
    (hasSent &&
      !!receivedToken?.id &&
      (receivedAmount ?? 0) > 0 &&
      (data.status === 'completed' || !!data.to_tx?.tx_id));
  return (
    <div className="flex flex-col gap-[16px] px-[12px] pb-[16px] pt-[12px] leading-[normal]">
      <div className="flex items-center justify-between gap-[8px]">
        <span className="shrink-0 text-12 font-normal text-r-neutral-foot">
          {timeLabel}
        </span>
        <div className="flex min-w-0 items-center gap-[4px]">
          <div className="flex w-max min-w-0 max-w-full items-center gap-[4px] text-[12px] font-normal leading-[normal] tracking-[0.036px] text-r-neutral-body">
            <span
              title={fromChain?.name}
              className="min-w-0 max-w-max flex-1 truncate"
            >
              {fromChain?.name}
            </span>
            <span className="inline-flex h-[12px] w-[12px] shrink-0 items-center justify-center text-r-neutral-foot">
              <RcIconHistoryChainArrow className="block shrink-0" />
            </span>
            <span
              title={toChain?.name}
              className="min-w-0 max-w-max flex-1 truncate"
            >
              {toChain?.name}
            </span>
          </div>
          <TxHashActions txId={txId} onOpen={onOpen} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-[8px]">
        <div className="flex min-w-0 items-center gap-[8px]">
          <img
            className="h-[32px] w-[32px] shrink-0 rounded-[9px] object-cover"
            src={data.aggregator?.logo_url || IconUnknown}
            width={32}
            height={32}
            alt=""
          />
          <div className="flex min-w-0 flex-col gap-[4px]">
            <span className="text-[12px] leading-[18px] text-r-neutral-title-1">
              {t('page.bridge.bridge')}
            </span>
            <span className="truncate text-[12px] text-r-neutral-foot">
              {data.aggregator?.name}
            </span>
          </div>
        </div>
        {hasSent && (
          <div className="flex shrink-0 flex-col items-end gap-[8px]">
            <MiniTokenAmount
              token={data.from_token}
              amount={sentAmount}
              sign="-"
              tone="text-r-neutral-title-1"
            />
            {hasReceived && (
              <MiniTokenAmount
                token={receivedToken}
                amount={receivedAmount}
                sign="+"
                tone="text-r-green-default"
                approx={receiving}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const DetailHistoryBody = ({
  data,
  timeLabel,
  txId,
  payAmount,
  receiveAmount,
  receiveToken,
  isSuccess,
  receiving,
  onOpen,
}: {
  data: BridgeHistory;
  timeLabel: string;
  txId: string;
  payAmount?: number;
  receiveAmount?: number;
  receiveToken?: TokenItem;
  isSuccess: boolean;
  receiving: boolean;
  onOpen: () => void;
}) => {
  const { t } = useTranslation();
  const isFailedOrRefunded = !isSuccess && !receiving;
  // 两侧统一使用较高档位。
  const sideLevel = Math.max(
    getHistorySideLevel(data.from_token, payAmount),
    getHistorySideLevel(receiveToken, receiveAmount, !isSuccess)
  );
  const compactArrow = sideLevel === 3;
  return (
    <div className="flex flex-col gap-[20px] p-[12px] dark:bg-r-neutral-card-1">
      <div className="flex items-center justify-between">
        <span className="text-[13px] leading-[normal] text-r-neutral-title-1">
          {timeLabel}
        </span>
        <div className="flex items-center gap-[4px]">
          <TxHashActions txId={txId} onOpen={onOpen} />
        </div>
      </div>

      <div
        className={clsx(
          'flex items-center gap-[8px]',
          isFailedOrRefunded && 'opacity-50'
        )}
      >
        <HistorySide
          token={data.from_token}
          amount={payAmount}
          level={sideLevel}
        />
        <span
          className={clsx(
            'inline-flex shrink-0 items-center justify-center text-r-neutral-foot',
            compactArrow ? 'h-[20px] w-[20px]' : 'h-[24px] w-[24px]'
          )}
        >
          <RcIconRouteArrow
            className={clsx(
              'block shrink-0',
              compactArrow && 'h-[20px] w-[20px]'
            )}
          />
        </span>
        <HistorySide
          token={receiveToken}
          amount={receiveAmount}
          approx={!isSuccess}
          align="end"
          level={sideLevel}
        />
      </div>

      <div className={clsx('flex items-center gap-[4px] text-r-neutral-foot')}>
        <span className="text-[12px]">{t('page.bridge.by')}</span>
        <span className="text-[13px] font-medium">{data.aggregator?.name}</span>
        {data.aggregator?.name?.toLowerCase() !==
          data.bridge?.name?.toLowerCase() && (
          <span className="text-[12px]">
            {t('page.bridge.via-bridge', {
              bridge: data.bridge?.name || '',
            })}
          </span>
        )}
      </div>
    </div>
  );
};

interface TransactionProps {
  data: BridgeHistory;
  local?: BridgeTxHistoryItem;
  variant?: 'detail' | 'general';
  displayTime?: number;
}
const Transaction = forwardRef<HTMLDivElement, TransactionProps>(
  ({ data, local, variant = 'detail', displayTime }, ref) => {
    data = mergeBridgeSourceStatus(data, local);
    const isSuccess = data.status === 'completed';
    const isSourceFailed = data.from_tx?.status
      ? data.from_tx.status === 'failed'
      : local?.status === 'fromFailed';
    // 源链失败即停止等待，即使接口整体状态仍是 pending。
    const receiving = data.status === 'pending' && !isSourceFailed;

    const txId =
      data.from_tx?.tx_id || data?.detail_url?.split('/').pop() || '';

    const gotoScan = () => {
      if (data?.detail_url) {
        openInTab(data.detail_url, !isTab);
      }
    };

    const receiveToken = isSuccess
      ? data.to_actual_token || data.to_token
      : data.to_token;
    const receiveAmount = isSuccess
      ? (data.actual?.receive_token_amount ?? data.quote?.receive_token_amount)
      : data.quote?.receive_token_amount;
    const payAmount = isSuccess
      ? (data.actual?.pay_token_amount ?? data.quote?.pay_token_amount)
      : data.quote?.pay_token_amount;

    return (
      <div
        className={clsx(
          'relative overflow-hidden rounded-[8px] border-2 border-solid border-white bg-r-neutral-bg1 text-r-neutral-body dark:bg-r-neutral-card-1 dark:shadow-none',
          variant === 'detail'
            ? 'dark:border-r-neutral-card-1'
            : 'dark:border-transparent'
        )}
        ref={ref}
      >
        {variant === 'general' ? (
          <GeneralHistoryBody
            data={data}
            timeLabel={sinceTime(displayTime ?? data.create_at)}
            txId={txId}
            payAmount={payAmount}
            receiveAmount={receiveAmount}
            receiveToken={receiveToken}
            receiving={receiving}
            sourceFailed={isSourceFailed}
            onOpen={gotoScan}
          />
        ) : (
          <DetailHistoryBody
            data={data}
            timeLabel={sinceTime(data.create_at)}
            txId={txId}
            payAmount={payAmount}
            receiveAmount={receiveAmount}
            receiveToken={receiveToken}
            isSuccess={isSuccess}
            receiving={receiving}
            onOpen={gotoScan}
          />
        )}

        <BridgeHistoryStatus data={data} local={local} />
      </div>
    );
  }
);

export const BridgeHistoryCard = Transaction;

const HistorySide = ({
  token,
  amount,
  approx,
  level,
  align = 'start',
}: {
  token?: TokenItem;
  amount?: number;
  approx?: boolean;
  level: number;
  align?: 'start' | 'end';
}) => {
  const compact = level === 3;
  const amountText = `${approx ? '≈' : ''}${formatAmount(amount || 0)}`;
  const symbol = token ? getTokenSymbol(token) : '';
  const stacked = level >= 2;

  return (
    <div
      className={clsx(
        'flex min-w-0 flex-1 items-center gap-[8px]',
        align === 'end' && 'justify-end'
      )}
    >
      <HistoryToken token={token} compact={compact} />
      <div
        className={clsx(
          'flex min-w-0 gap-[2px] font-medium leading-[17px] text-r-neutral-title-1',
          compact ? 'text-[13px]' : 'text-[14px]',
          stacked
            ? ['flex-col', align === 'end' ? 'items-end' : 'items-start']
            : 'items-center'
        )}
      >
        <span className="min-w-0 max-w-full truncate" title={amountText}>
          {amountText}
        </span>
        <span className="min-w-0 max-w-full truncate" title={symbol}>
          <BridgeHistoryTokenSymbol
            token={token}
            underline={false}
            className={clsx(
              'hover:underline',
              stacked && 'text-r-neutral-foot'
            )}
          />
        </span>
      </div>
    </div>
  );
};

const HistoryList = () => {
  const { txList, loading, loadingMore, ref } = useBridgeHistory();
  const { t } = useTranslation();
  const wallet = useWallet();
  const address = useRabbySelector(
    (state) => state.account.currentAccount?.address || ''
  );
  const [locals, setLocals] = useState<BridgeTxHistoryItem[]>([]);
  const statusKey = bridgeHistoryStatusKey(txList?.list);

  useEffect(() => {
    let disposed = false;
    if (!address) {
      setLocals([]);
      return;
    }
    // 列表刷新时同步本地源链状态。
    wallet.getBridgeTxHistory(address).then((list) => {
      if (!disposed) setLocals(list || []);
    });
    return () => {
      disposed = true;
    };
  }, [address, statusKey, wallet]);

  if (!loading && (!txList || !txList?.list?.length)) {
    return (
      <div className="w-full h-full flex flex-col items-center">
        <RCIconCCEmpty
          viewBox="0 0 40 40"
          className="w-[52px] h-[52px] mx-auto mt-[112px] mb-24 text-r-neutral-body"
        />
        <p className="text-center text-r-neutral-body text-14">
          {t('page.bridge.no-transaction-records')}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-y-auto max-h-[434px] space-y-[12px] pb-20">
      {txList?.list
        ?.sort((a, b) => {
          let aIndex = 0,
            bIndex = 0;
          if (a.status === 'pending') {
            aIndex = 1;
          }
          if (b.status === 'pending') {
            bIndex = 1;
          }
          return bIndex - aIndex;
        })
        ?.map((swap, idx) => (
          <Transaction
            ref={txList?.list.length - 1 === idx ? ref : undefined}
            key={`${swap.detail_url}-${idx}`}
            data={swap}
            local={findLocalBridgeTx(locals, swap.from_tx?.tx_id)}
          />
        ))}
      {((loading && !txList) || loadingMore) && (
        <>
          <SkeletonInput
            classNames={{
              root: 'w-full h-[168px] rounded-[6px]',
              content: 'w-full h-[168px] rounded-[6px]',
            }}
            active
          />
          <SkeletonInput
            classNames={{
              root: 'w-full h-[168px] rounded-[6px]',
              content: 'w-full h-[168px] rounded-[6px]',
            }}
            active
          />
        </>
      )}
    </div>
  );
};

export const BridgeTxHistory = ({
  visible,
  onClose,
  getContainer,
}: {
  visible: boolean;
  onClose: () => void;
  getContainer?: DrawerProps['getContainer'];
}) => {
  const { t } = useTranslation();
  return (
    <Popup
      open={visible}
      title={t('page.bridge.history')}
      size={494}
      push={false}
      onClose={onClose}
      closable
      styles={{
        body: {
          paddingTop: 16,
          paddingBottom: 0,
        },
      }}
      destroyOnHidden
      isSupportDarkMode
      isNew
      getContainer={getContainer}
    >
      <HistoryList />
    </Popup>
  );
};
