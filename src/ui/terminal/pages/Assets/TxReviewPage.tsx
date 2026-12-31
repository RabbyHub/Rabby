import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { useRequest } from 'ahooks';
import type { BridgeHistory } from '@rabby-wallet/rabby-api/dist/types';
import { RcIconCheckCC } from 'ui/assets/terminal';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { historyDbService } from '@/db/services/historyDbService';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { useContactBookStore } from '@/ui/state/contactBook';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useWhitelistStore } from '@/ui/state/whitelist';
import { useRabbyDispatch } from '@/ui/store';
import { openInTab, useWallet } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { getBridgeLookupSession } from '@/ui/views/History/utils/bridgeHistoryLookup';
import {
  historyTxKey,
  isBridgeCandidate,
} from '@/ui/views/History/utils/mergeBridgeHistory';
import { getTxScanLink } from '@/utils';
import { filterMyAccounts } from '@/utils/account';
import { findChainByServerID } from '@/utils/chain';
import { DEFAULT_PATH } from '../../routes';
import { getBridgeDisplayPresentation } from './components/History/bridgeHistoryAdapter';
import {
  formatAddressWithAlias,
  formatTxDateTime,
  getApproveSummary,
  getTxActionTitle,
  readHistoryTokenSymbol,
  resolveTxActionKind,
} from './components/History/historyFormatters';
import { TxActionGlyph } from './components/History/TxActionGlyph';
import { HistoryReviewChat } from './txReview/HistoryReviewChat';
import type { HistoryReviewContext } from './txReview/txReviewEngine';

const EMPTY_STRING_ARRAY: string[] = [];

const CopyIcon = () => (
  <svg viewBox="0 0 14 14" fill="none" className="h-12 w-12" aria-hidden="true">
    <rect
      x="4.5"
      y="4.5"
      width="7"
      height="7"
      rx="1.2"
      stroke="currentColor"
      strokeWidth="1.2"
    />
    <path
      d="M9.5 4.5V3.3C9.5 2.7 9 2.2 8.4 2.2H3.3C2.7 2.2 2.2 2.7 2.2 3.3V8.4C2.2 9 2.7 9.5 3.3 9.5H4.5"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
  </svg>
);

const ExternalLinkIcon = () => (
  <svg viewBox="0 0 14 14" fill="none" className="h-12 w-12" aria-hidden="true">
    <path
      d="M8.5 2.2H11.8V5.5M11.8 2.2L6.6 7.4M10.5 8.1V10.5C10.5 11.2 9.9 11.8 9.2 11.8H3.5C2.8 11.8 2.2 11.2 2.2 10.5V4.8C2.2 4.1 2.8 3.5 3.5 3.5H5.9"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const TokenBadge = ({
  logoUrl,
  symbol,
}: {
  logoUrl?: string;
  symbol: string;
}) =>
  logoUrl ? (
    <img
      src={logoUrl}
      alt={symbol}
      className="h-20 w-20 shrink-0 rounded-full bg-term-card-bg-small object-cover"
    />
  ) : (
    <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-term-card-bg-small text-term-tag-label font-medium text-term-text-body">
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );

const cardClassName =
  'min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large';

/**
 * 独立的历史交易安全审核新标签页（`/terminal.html#/assets/tx-review?chain=...&tx=...`）。
 * 采用与 Signatures 审核页一致的 4+8 双栏布局：左栏展示只读交易拆解，右栏提供安全核查卡片与交互问答。
 */
const TxReviewPage = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();
  const contactBook = useContactBookStore();

  const searchParams = useMemo(() => new URLSearchParams(location.search), [
    location.search,
  ]);
  const chainParam = (searchParams.get('chain') || '').trim().toLowerCase();
  const txHashParam = (searchParams.get('tx') || '').trim().toLowerCase();
  const bridgeHintParam = searchParams.get('bridge') === '1';

  // 严格三态锁屏门禁，未解锁不渲染任何历史数据
  const unlocked = useWalletStatusStore(
    (s) => s.isInitialized && s.isBooted && s.isUnlocked
  );
  useSyncCurrentAccount();
  const currentAccount = useCurrentAccount();
  const [accountReady, setAccountReady] = useState(false);

  useEffect(() => {
    let active = true;
    if (!unlocked) {
      setAccountReady(false);
      return;
    }
    setAccountReady(false);
    dispatch.account
      .getCurrentAccountAsync()
      .catch(() => undefined)
      .finally(() => {
        if (active) {
          setAccountReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, [unlocked, dispatch.account]);

  const effectiveAccount = unlocked && accountReady ? currentAccount : null;
  const activeAddress = effectiveAccount?.address?.toLowerCase() || '';
  const queryKey =
    unlocked && effectiveAccount && activeAddress && txHashParam
      ? `${activeAddress}:${chainParam}:${txHashParam}`
      : null;

  // 直接只读查询本地 IndexedDB 历史表（关闭诈骗过滤，确保可疑/诈骗交易也能进入审核页）
  const [matchedTx, setMatchedTx] = useState<TxHistoryItemRow | null>(null);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!queryKey) {
      setMatchedTx(null);
      setResolvedKey(null);
      return;
    }
    void historyDbService
      .queryRecent({
        address: activeAddress,
        isFilterScam: false,
        predicate: (row) =>
          row.id.toLowerCase() === txHashParam &&
          (!chainParam || row.chain.toLowerCase() === chainParam),
        limit: 1,
      })
      .then((rows) => {
        if (!active) return;
        setMatchedTx(rows[0] ?? null);
        setResolvedKey(queryKey);
      })
      .catch(() => {
        if (!active) return;
        setMatchedTx(null);
        setResolvedKey(queryKey);
      });
    return () => {
      active = false;
    };
  }, [queryKey, activeAddress, chainParam, txHashParam]);

  const whitelist = useWhitelistStore(
    (s) => s.whitelists ?? EMPTY_STRING_ARRAY
  );
  const { data: myAddresses } = useRequest(
    async () => {
      const accounts = await wallet.getAllVisibleAccountsArray();
      return accounts
        .filter((item) => filterMyAccounts(item).isMyImported)
        .map((item) => item.address);
    },
    { ready: unlocked, refreshDeps: [unlocked] }
  );

  const trustedAddresses = useMemo(() => {
    const set = new Set<string>();
    for (const addr of whitelist) set.add(addr.toLowerCase());
    for (const addr of myAddresses || EMPTY_STRING_ARRAY) {
      set.add(addr.toLowerCase());
    }
    return set;
  }, [whitelist, myAddresses]);

  const resolveAlias = useCallback(
    (address?: string | null) =>
      address ? contactBook[address.toLowerCase()]?.name || '' : '',
    [contactBook]
  );

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const handleCopy = useCallback(async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      if (!mountedRef.current) return;
      setCopiedKey(key);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        if (mountedRef.current) {
          setCopiedKey(null);
        }
      }, 1800);
    } catch {
      // 受限剪贴板环境忽略异常
    }
  }, []);

  const tx = resolvedKey === queryKey ? matchedTx : null;
  const isResolving =
    unlocked &&
    (!accountReady || Boolean(queryKey && resolvedKey !== queryKey));

  // 若为 Bridge 交易（从 Bridge 详情进入或符合桥合约特征），读取跨链元数据以便左栏展示源/目标网络与双边资产流。
  const [bridgeRecord, setBridgeRecord] = useState<BridgeHistory | null>(null);

  useEffect(() => {
    let active = true;
    if (!unlocked || !activeAddress || !tx) {
      setBridgeRecord(null);
      return;
    }
    const session = getBridgeLookupSession(activeAddress);
    const txKey = historyTxKey(tx.chain, tx.id);
    const cached =
      session.results.get(txKey) ||
      session.snapshot.find(
        (item) =>
          historyTxKey(item.from_token?.chain, item.from_tx?.tx_id) === txKey ||
          historyTxKey(
            item.to_actual_token?.chain || item.to_token?.chain,
            item.to_tx?.tx_id
          ) === txKey
      );
    if (cached) {
      setBridgeRecord(cached);
      return;
    }
    if (!bridgeHintParam && !isBridgeCandidate(tx, activeAddress)) {
      setBridgeRecord(null);
      return;
    }
    wallet.openapi
      .getBridgeHistoryListByTxIds({ from_tx_ids: [tx.id] })
      .then((res) => {
        if (!active) return;
        const matched = (res?.history_list || []).find(
          (item) =>
            item.from_tx?.tx_id?.toLowerCase() === tx.id.toLowerCase() ||
            item.to_tx?.tx_id?.toLowerCase() === tx.id.toLowerCase()
        );
        setBridgeRecord(matched ?? null);
      })
      .catch(() => {
        if (active) setBridgeRecord(null);
      });
    return () => {
      active = false;
    };
  }, [unlocked, activeAddress, tx, bridgeHintParam, wallet]);

  const chain = tx ? findChainByServerID(tx.chain) : undefined;
  const chainName = tx ? chain?.name || tx.chain : '';

  const reviewContext = useMemo<HistoryReviewContext>(
    () => ({
      chainName,
      chainEnum: chain?.enum,
      nativeSymbol: chain?.nativeTokenSymbol || '',
      trustedAddresses,
      resolveAlias,
    }),
    [chainName, chain, trustedAddresses, resolveAlias]
  );

  if (!unlocked) {
    return (
      <div className="grid flex-1 place-items-center font-term">
        <div className="max-w-[380px] rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-24 text-center">
          <h2 className="m-0 text-term-subtitle-18 font-bold text-term-title-1">
            {t('page.terminal.assets.lockedTitle')}
          </h2>
          <p className="m-0 mt-8 text-term-body-14 text-term-text-foot">
            {t('page.terminal.assets.lockedDesc')}
          </p>
        </div>
      </div>
    );
  }

  if (isResolving) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-16 font-term">
        <div className="h-[24px] w-[160px] rounded-[6px] bg-term-card-bg-small motion-safe:animate-pulse" />
        <div className="grid min-h-0 flex-1 grid-cols-12 gap-20 max-[900px]:grid-cols-1">
          <div className={cn(cardClassName, 'col-span-4 min-h-[360px] p-16')}>
            <div className="h-[28px] w-[60%] rounded-[6px] bg-term-card-bg-small motion-safe:animate-pulse" />
            <div className="mt-16 h-[120px] rounded-term-element bg-term-card-bg-small motion-safe:animate-pulse" />
          </div>
          <div className={cn(cardClassName, 'col-span-8 min-h-[360px] p-16')}>
            <div className="h-[28px] w-[40%] rounded-[6px] bg-term-card-bg-small motion-safe:animate-pulse" />
            <div className="mt-16 h-[220px] rounded-term-element bg-term-card-bg-small motion-safe:animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!tx) {
    return (
      <div className="grid flex-1 place-items-center font-term">
        <div className="max-w-[420px] rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-24 text-center">
          <h2 className="m-0 text-term-subtitle-18 font-bold text-term-title-1">
            {t('page.terminal.assets.txReview.notFoundTitle')}
          </h2>
          <p className="m-0 mt-8 text-term-body-14 text-term-text-foot">
            {t('page.terminal.assets.txReview.notFoundDesc')}
          </p>
          <Link
            to={DEFAULT_PATH}
            className="mt-16 inline-flex h-[36px] items-center justify-center rounded-term-element border border-solid border-term-line-card-sm bg-term-brand-2 px-16 text-term-body-14 font-medium text-term-title-1 no-underline hover:border-term-brand-disable"
          >
            {t('page.terminal.assets.txReview.backToAssets')}
          </Link>
        </div>
      </div>
    );
  }

  const bridgePresentation = bridgeRecord
    ? getBridgeDisplayPresentation(
        {
          kind: 'bridge',
          key: `bridge:${historyTxKey(
            bridgeRecord.from_token?.chain,
            bridgeRecord.from_tx?.tx_id
          )}`,
          item: bridgeRecord,
          anchorKey: historyTxKey(tx.chain, tx.id),
          anchorTx: tx,
          sourceTx:
            bridgeRecord.from_tx?.tx_id?.toLowerCase() === tx.id.toLowerCase()
              ? tx
              : undefined,
        },
        activeAddress
      )
    : null;
  const bridgeFromChain = bridgePresentation
    ? findChainByServerID(bridgePresentation.fromChainId)
    : undefined;
  const bridgeToChain = bridgePresentation
    ? findChainByServerID(bridgePresentation.toChainId)
    : undefined;
  const bridgeFromChainName =
    bridgeFromChain?.name || bridgePresentation?.fromChainId || chainName;
  const bridgeToChainName =
    bridgeToChain?.name || bridgePresentation?.toChainId || '';

  const kind = bridgePresentation
    ? 'bridge'
    : resolveTxActionKind(tx, chain?.enum);
  const title = bridgePresentation ? 'Bridge' : getTxActionTitle(tx, kind);
  const approveSummary = getApproveSummary(tx);
  const isFailed = bridgePresentation
    ? bridgePresentation.isFailed
    : tx.tx?.status === 0;
  const isScam = Boolean(tx.is_scam);
  const explorerUrl = chain?.scanLink
    ? getTxScanLink(chain.scanLink, tx.id)
    : '';
  const bridgeToExplorerUrl =
    bridgeToChain?.scanLink && bridgePresentation?.toTxId
      ? getTxScanLink(bridgeToChain.scanLink, bridgePresentation.toTxId)
      : '';
  const initiatorAddr = tx.tx?.from_addr || '';
  const initiatorInfo = formatAddressWithAlias(initiatorAddr, resolveAlias);
  const counterpartyAddr =
    kind === 'receive'
      ? tx.other_addr || tx.tx?.from_addr || ''
      : kind === 'approve' || kind === 'revoke'
      ? approveSummary?.spender || tx.other_addr || ''
      : tx.other_addr || tx.tx?.to_addr || '';
  const counterpartyInfo = formatAddressWithAlias(
    counterpartyAddr,
    resolveAlias
  );
  const isGasKind =
    kind === 'gas_deposit' || kind === 'gas_receive' || kind === 'gas_withdraw';
  const showProtocolRow =
    !isGasKind &&
    kind !== 'receive' &&
    kind !== 'send' &&
    Boolean(tx.project_item?.name || tx.project_id);
  const showAddressRoleRow =
    !isGasKind &&
    (kind === 'receive' ||
      kind === 'send' ||
      kind === 'approve' ||
      kind === 'revoke' ||
      (!showProtocolRow && Boolean(counterpartyAddr)));
  const roleLabel =
    kind === 'receive'
      ? t('page.terminal.assets.txSender')
      : kind === 'approve' || kind === 'revoke'
      ? t('page.terminal.assets.txSpender')
      : t('page.terminal.assets.txRecipient');
  const protocolLabel =
    kind === 'swap'
      ? t('page.terminal.assets.txProtocol')
      : t('page.terminal.assets.txProtocolRoute');
  const ethGasFee = Number(tx.tx?.eth_gas_fee ?? 0);
  const usdGasFee = Number(tx.tx?.usd_gas_fee ?? 0);
  const hasGasFee = Number.isFinite(ethGasFee) && ethGasFee > 0;
  const hasFlows = Boolean(tx.receives?.length || tx.sends?.length);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-16 font-term">
      <div className="flex shrink-0 items-center justify-between gap-12">
        <Link
          to={DEFAULT_PATH}
          className="inline-flex items-center gap-6 text-term-body-14 font-medium text-term-text-foot no-underline transition-colors hover:text-term-title-1"
        >
          <span aria-hidden="true">←</span>
          <span>{t('page.terminal.assets.txReview.backToAssets')}</span>
        </Link>
        <span className="rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4 text-term-caption-1 font-medium text-term-text-foot">
          {t('page.terminal.assets.txReview.readOnlyBadge')}
        </span>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-12 gap-20 max-[900px]:grid-cols-1">
        {/* 左栏：交易只读结构化详情（4 列） */}
        <article
          className={cn(
            cardClassName,
            'col-span-4 flex min-h-0 flex-col overflow-hidden max-[900px]:col-span-1'
          )}
        >
          <header className="flex shrink-0 items-center gap-12 border-b border-solid border-term-line p-16">
            <TxActionGlyph
              kind={kind}
              chainLogo={
                bridgePresentation ? bridgeFromChain?.logo : chain?.logo
              }
              chainName={bridgePresentation ? bridgeFromChainName : chainName}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-6">
                <h1 className="m-0 truncate text-term-body-16 font-medium text-term-title-1">
                  {title}
                </h1>
                {isScam ? (
                  <span className="shrink-0 rounded-[4px] bg-term-orange-bg-1 px-6 py-[2px] text-term-tag-label font-medium text-term-orange-default">
                    {t('page.terminal.assets.scamTx')}
                  </span>
                ) : null}
              </div>
              <p className="m-0 mt-2 text-term-caption-1 text-term-text-foot tabular-nums">
                {formatTxDateTime(tx.time_at)}
              </p>
            </div>
          </header>

          <div className="flex min-h-0 flex-1 flex-col gap-16 overflow-y-auto overscroll-contain p-16">
            {bridgePresentation &&
            (bridgePresentation.hasReceived || bridgePresentation.hasSent) ? (
              <div className="flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12">
                {bridgePresentation.hasReceived ? (
                  <div
                    className={cn(
                      'flex items-center justify-between gap-10 text-term-body-14 tabular-nums',
                      bridgePresentation.isFailed && 'opacity-50'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-8">
                      <TokenBadge
                        logoUrl={bridgePresentation.receiveToken?.logo_url}
                        symbol={bridgePresentation.receiveSymbol}
                      />
                      <span
                        className={cn(
                          'flex min-w-0 items-center gap-4 font-medium',
                          bridgePresentation.isFailed
                            ? 'text-term-title-1'
                            : 'text-term-green-default'
                        )}
                      >
                        <span className="shrink-0">
                          + {bridgePresentation.receiveApprox ? '≈' : ''}
                          {formatTokenAmount(
                            Math.abs(bridgePresentation.receiveAmount)
                          )}
                        </span>
                        <span
                          title={bridgePresentation.receiveSymbol}
                          className="min-w-0 max-w-[140px] truncate"
                        >
                          {bridgePresentation.receiveSymbol}
                        </span>
                      </span>
                    </div>
                  </div>
                ) : null}
                {bridgePresentation.hasSent ? (
                  <div
                    className={cn(
                      'flex items-center justify-between gap-10 text-term-body-14 tabular-nums',
                      bridgePresentation.isFailed && 'opacity-50'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-8">
                      <TokenBadge
                        logoUrl={bridgePresentation.payToken?.logo_url}
                        symbol={bridgePresentation.paySymbol}
                      />
                      <span className="flex min-w-0 items-center gap-4 font-medium text-term-title-1">
                        <span className="shrink-0">
                          -{' '}
                          {formatTokenAmount(
                            Math.abs(bridgePresentation.payAmount)
                          )}
                        </span>
                        <span
                          title={bridgePresentation.paySymbol}
                          className="min-w-0 max-w-[140px] truncate"
                        >
                          {bridgePresentation.paySymbol}
                        </span>
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : hasFlows ? (
              <div className="flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12">
                {(tx.receives || []).map((item, idx) => {
                  const sym = readHistoryTokenSymbol(item.token, item.token_id);
                  // 历史成交价可能缺失，避免回退现价造成失真，暂不展示美元估值
                  // const usd =
                  //   Number(item.amount) *
                  //   Number(item.price || item.token?.price || 0);
                  return (
                    <div
                      key={`r-${item.token_id}-${idx}`}
                      className={cn(
                        'flex items-center justify-between gap-10 text-term-body-14 tabular-nums',
                        isFailed && 'opacity-50'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-8">
                        <TokenBadge
                          logoUrl={item.token?.logo_url}
                          symbol={sym}
                        />
                        <span
                          className={cn(
                            'flex min-w-0 items-center gap-4 font-medium',
                            isFailed
                              ? 'text-term-title-1'
                              : 'text-term-green-default'
                          )}
                        >
                          <span className="shrink-0">
                            + {formatTokenAmount(Math.abs(item.amount))}
                          </span>
                          <span
                            title={sym}
                            className="min-w-0 max-w-[140px] truncate"
                          >
                            {sym}
                          </span>
                        </span>
                      </div>
                      {/* {Number.isFinite(usd) && usd > 0 ? (
                        <span className="shrink-0 text-term-caption-1 text-term-text-foot">
                          ≈ {formatUsdValue(usd)}
                        </span>
                      ) : null} */}
                    </div>
                  );
                })}
                {(tx.sends || []).map((item, idx) => {
                  const sym = readHistoryTokenSymbol(item.token, item.token_id);
                  // 历史成交价可能缺失，避免回退现价造成失真，暂不展示美元估值
                  // const usd =
                  //   Number(item.amount) *
                  //   Number(item.price || item.token?.price || 0);
                  return (
                    <div
                      key={`s-${item.token_id}-${idx}`}
                      className={cn(
                        'flex items-center justify-between gap-10 text-term-body-14 tabular-nums',
                        isFailed && 'opacity-50'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-8">
                        <TokenBadge
                          logoUrl={item.token?.logo_url}
                          symbol={sym}
                        />
                        <span className="flex min-w-0 items-center gap-4 font-medium text-term-title-1">
                          <span className="shrink-0">
                            - {formatTokenAmount(Math.abs(item.amount))}
                          </span>
                          <span
                            title={sym}
                            className="min-w-0 max-w-[140px] truncate"
                          >
                            {sym}
                          </span>
                        </span>
                      </div>
                      {/* {Number.isFinite(usd) && usd > 0 ? (
                        <span className="shrink-0 text-term-caption-1 text-term-text-foot">
                          ≈ {formatUsdValue(usd)}
                        </span>
                      ) : null} */}
                    </div>
                  );
                })}
              </div>
            ) : approveSummary ? (
              <div
                className={cn(
                  'flex items-center gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12 text-term-body-14 tabular-nums',
                  isFailed && 'opacity-50'
                )}
              >
                <TokenBadge
                  logoUrl={approveSummary.logoUrl}
                  symbol={approveSummary.symbol}
                />
                <span className="flex min-w-0 items-center gap-4 font-medium text-term-title-1">
                  <span className="shrink-0">
                    {approveSummary.isRevoke
                      ? 'Revoke'
                      : approveSummary.isUnlimited
                      ? `Approve ${t('page.terminal.assets.unlimited')}`
                      : `Approve ${formatTokenAmount(approveSummary.amount)}`}
                  </span>
                  <span
                    title={approveSummary.symbol}
                    className="min-w-0 max-w-[160px] truncate"
                  >
                    {approveSummary.symbol}
                  </span>
                </span>
              </div>
            ) : null}

            <dl className="m-0 flex flex-col gap-12 text-term-caption-2 font-normal">
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {t('page.terminal.assets.txStatus')}
                </dt>
                <dd
                  className={cn(
                    'm-0',
                    isFailed
                      ? 'text-term-caption-1 font-medium text-term-red-default'
                      : 'text-term-title-1'
                  )}
                >
                  {isFailed
                    ? t('page.terminal.assets.txStatusFailed')
                    : t('page.terminal.assets.txStatusSuccess')}
                </dd>
              </div>

              {bridgePresentation ? (
                <>
                  <div className="flex items-center justify-between gap-12">
                    <dt className="shrink-0 text-term-text-foot">
                      {t('page.terminal.assets.txSourceNetwork')}
                    </dt>
                    <dd className="m-0 flex items-center gap-6 text-term-title-1">
                      {bridgeFromChain?.logo ? (
                        <img
                          src={bridgeFromChain.logo}
                          alt={bridgeFromChainName}
                          className="h-16 w-16 shrink-0 rounded-full object-contain"
                        />
                      ) : null}
                      <span>{bridgeFromChainName}</span>
                    </dd>
                  </div>
                  {bridgeToChainName ? (
                    <div className="flex items-center justify-between gap-12">
                      <dt className="shrink-0 text-term-text-foot">
                        {t('page.terminal.assets.txDestinationNetwork')}
                      </dt>
                      <dd className="m-0 flex items-center gap-6 text-term-title-1">
                        {bridgeToChain?.logo ? (
                          <img
                            src={bridgeToChain.logo}
                            alt={bridgeToChainName}
                            className="h-16 w-16 shrink-0 rounded-full object-contain"
                          />
                        ) : null}
                        <span>{bridgeToChainName}</span>
                      </dd>
                    </div>
                  ) : null}
                  {bridgePresentation.toTxId ? (
                    <div className="flex items-center justify-between gap-12">
                      <dt className="shrink-0 text-term-text-foot">
                        {t('page.terminal.assets.txDestinationHash')}
                      </dt>
                      <dd className="m-0 flex min-w-0 items-center gap-6">
                        {bridgeToExplorerUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              openInTab(bridgeToExplorerUrl, false)
                            }
                            title={t('page.terminal.assets.viewOnExplorer')}
                            className="inline-flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 font-mono text-term-caption-2 text-term-text-foot transition-colors hover:text-term-text-body hover:underline"
                          >
                            <span>{ellipsis(bridgePresentation.toTxId)}</span>
                            <ExternalLinkIcon />
                          </button>
                        ) : (
                          <span
                            title={bridgePresentation.toTxId}
                            className="font-mono text-term-text-foot"
                          >
                            {ellipsis(bridgePresentation.toTxId)}
                          </span>
                        )}
                      </dd>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {t('page.terminal.assets.txNetwork')}
                  </dt>
                  <dd className="m-0 flex items-center gap-6 text-term-title-1">
                    {chain?.logo ? (
                      <img
                        src={chain.logo}
                        alt={chainName}
                        className="h-16 w-16 shrink-0 rounded-full object-contain"
                      />
                    ) : null}
                    <span>{chainName}</span>
                  </dd>
                </div>
              )}

              {isGasKind ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {t('page.terminal.assets.txProtocol')}
                  </dt>
                  <dd className="m-0 text-term-title-1">Gas Account</dd>
                </div>
              ) : null}

              {showProtocolRow ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {protocolLabel}
                  </dt>
                  <dd className="m-0 flex min-w-0 items-center gap-6 text-term-title-1">
                    {tx.project_item?.logo_url ? (
                      <img
                        src={tx.project_item.logo_url}
                        alt={tx.project_item.name}
                        className="h-16 w-16 shrink-0 rounded-full object-cover"
                      />
                    ) : null}
                    <span className="truncate">
                      {tx.project_item?.name || tx.project_id}
                    </span>
                  </dd>
                </div>
              ) : null}

              {showAddressRoleRow && counterpartyAddr ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">{roleLabel}</dt>
                  <dd className="m-0 flex min-w-0 items-center gap-6 text-term-title-1">
                    {counterpartyInfo.alias ? (
                      <span className="truncate text-term-title-1">
                        {counterpartyInfo.alias}
                      </span>
                    ) : null}
                    <span
                      title={counterpartyAddr}
                      className={cn(
                        'shrink-0 font-mono',
                        counterpartyInfo.alias
                          ? 'text-term-text-foot'
                          : 'text-term-title-1'
                      )}
                    >
                      {counterpartyInfo.shortAddress}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy('counterparty', counterpartyAddr)
                      }
                      aria-label={t('page.terminal.assets.copyAddress')}
                      className="grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
                    >
                      {copiedKey === 'counterparty' ? (
                        <RcIconCheckCC className="h-12 w-12 text-term-text-body" />
                      ) : (
                        <CopyIcon />
                      )}
                    </button>
                  </dd>
                </div>
              ) : null}

              {initiatorAddr ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {t('page.terminal.assets.txInitiatingAddress')}
                  </dt>
                  <dd className="m-0 flex min-w-0 items-center gap-6 text-term-title-1">
                    {initiatorInfo.alias ? (
                      <span className="truncate text-term-title-1">
                        {initiatorInfo.alias}
                      </span>
                    ) : null}
                    <span
                      title={initiatorAddr}
                      className={cn(
                        'shrink-0 font-mono',
                        initiatorInfo.alias
                          ? 'text-term-text-foot'
                          : 'text-term-title-1'
                      )}
                    >
                      {initiatorInfo.shortAddress}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy('initiator', initiatorAddr)
                      }
                      aria-label={t('page.terminal.assets.copyAddress')}
                      className="grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
                    >
                      {copiedKey === 'initiator' ? (
                        <RcIconCheckCC className="h-12 w-12 text-term-text-body" />
                      ) : (
                        <CopyIcon />
                      )}
                    </button>
                  </dd>
                </div>
              ) : null}

              {hasGasFee ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {t('page.terminal.assets.txGasFee')}
                  </dt>
                  <dd className="m-0 text-term-text-foot tabular-nums">
                    {formatTokenAmount(ethGasFee)}{' '}
                    {chain?.nativeTokenSymbol || ''}
                    {Number.isFinite(usdGasFee) && usdGasFee > 0 ? (
                      <span className="ml-4">
                        ({formatUsdValue(usdGasFee)})
                      </span>
                    ) : null}
                  </dd>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {t('page.terminal.assets.txHash')}
                </dt>
                <dd className="m-0 flex min-w-0 items-center gap-6">
                  {explorerUrl ? (
                    <button
                      type="button"
                      onClick={() => openInTab(explorerUrl, false)}
                      title={t('page.terminal.assets.viewOnExplorer')}
                      className="inline-flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 font-mono text-term-caption-2 text-term-text-foot transition-colors hover:text-term-text-body hover:underline"
                    >
                      <span>{ellipsis(tx.id)}</span>
                      <ExternalLinkIcon />
                    </button>
                  ) : (
                    <span
                      title={tx.id}
                      className="font-mono text-term-text-foot"
                    >
                      {ellipsis(tx.id)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopy('hash', tx.id)}
                    aria-label={t('page.terminal.assets.copyHash')}
                    className="grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
                  >
                    {copiedKey === 'hash' ? (
                      <RcIconCheckCC className="h-12 w-12 text-term-text-body" />
                    ) : (
                      <CopyIcon />
                    )}
                  </button>
                </dd>
              </div>
            </dl>
          </div>
        </article>

        {/* 右栏：安全核查卡片 + 问答对话区（8 列，结构完全对齐 Signatures） */}
        <aside
          className={cn(
            cardClassName,
            'col-span-8 flex min-h-0 flex-col p-16 max-[900px]:col-span-1 max-[900px]:h-[600px]'
          )}
        >
          <header className="flex items-center gap-8 border-b border-solid border-term-line pb-12">
            <svg
              viewBox="0 0 24 24"
              className="h-18 w-18 shrink-0 text-term-brand-default"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3 4.5 5.8v5.7c0 4.3 3.1 7.7 7.5 9.5 4.4-1.8 7.5-5.2 7.5-9.5V5.8Z" />
            </svg>
            <h2 className="m-0 text-term-body-16 font-bold text-term-title-1">
              {t('page.terminal.assets.securityReview')}
            </h2>
          </header>
          <HistoryReviewChat tx={tx} context={reviewContext} />
        </aside>
      </div>
    </div>
  );
};

export default TxReviewPage;
