import React, { useEffect, useState } from 'react';
import { Popover } from 'antd';
import type { PopoverProps } from 'antd';
import { useQuery } from '@tanstack/react-query';
import type {
  TokenEntityDetail,
  TokenItemWithEntity,
} from '@rabby-wallet/rabby-api/dist/types';
import { useTranslation } from 'react-i18next';
import { findChainByServerID } from '@/utils/chain';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import { openInTab } from '@/ui/utils';
import { getTokenSymbol } from '@/ui/utils/token';
import { balanceOf, formatSwapAmount } from './quotes';
import { Skeleton } from './Skeleton';

const MAX_VISIBLE_LOGOS = 5;
const SAFE_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const formatCompactUsd = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) {
    return '';
  }
  if (value >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(2)}K`;
  return `$${value.toFixed(2)}`;
};

function IdentityIcon({ safe }: { safe: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={
        safe
          ? 'size-16 text-term-green-default'
          : 'size-16 text-term-orange-default'
      }
    >
      {safe ? (
        <path d="M8 1.5 13 3.5v4c0 3.5-2.2 5.6-5 7-2.8-1.4-5-3.5-5-7v-4L8 1.5ZM5.8 7.8l1.6 1.6 3-3.3" />
      ) : (
        <path d="M8 1.6 15 14H1L8 1.6ZM8 6.3v3.3m0 2.1v.1" />
      )}
    </svg>
  );
}

function ExternalLinkIcon() {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-12 shrink-0"
      aria-hidden="true"
    >
      <path d="M7.5 2H10v2.5M10 2 5.5 6.5M9 7v2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h2" />
    </svg>
  );
}

type SiteBadgeItem = {
  name: string;
  logo_url?: string;
};

/** 交易所 / 收录平台图标行（最多展示 5 个图标，重叠堆叠，超出显示 +N） */
function SiteLogoStrip({ items }: { items: SiteBadgeItem[] }) {
  const visible = items.slice(0, MAX_VISIBLE_LOGOS);
  const rest = items.length - visible.length;
  return (
    <div className="flex items-center justify-end gap-6">
      <span className="flex shrink-0 items-center -space-x-4">
        {visible.map((item, idx) =>
          item.logo_url ? (
            <img
              key={`${item.name}-${idx}`}
              src={item.logo_url}
              alt={item.name}
              title={item.name}
              loading="lazy"
              decoding="async"
              className="size-16 shrink-0 rounded-full bg-term-bg-pop object-cover ring-[1.5px] ring-term-bg-pop"
            />
          ) : (
            <span
              key={`${item.name}-${idx}`}
              title={item.name}
              className="grid size-16 shrink-0 place-items-center rounded-full bg-term-card-bg-small text-term-tag-label font-medium text-term-text-body ring-[1.5px] ring-term-bg-pop"
            >
              {item.name.slice(0, 1).toUpperCase()}
            </span>
          )
        )}
      </span>
      {rest > 0 ? (
        <span className="shrink-0 text-term-caption-1 font-medium text-term-text-foot tabular-nums">
          +{rest}
        </span>
      ) : null}
    </div>
  );
}

function identityOf(
  token: TokenItemWithEntity,
  data?: TokenEntityDetail,
  fallbackVerified = false
) {
  const chain = findChainByServerID(token.chain);
  const native =
    chain?.nativeTokenAddress.toLowerCase() === token.id.toLowerCase();
  const entity =
    data?.chain === token.chain &&
    data.token_id?.toLowerCase() === token.id.toLowerCase()
      ? data
      : undefined;
  const domain =
    entity?.is_domain_verified === true && entity.domain_id?.trim()
      ? entity.domain_id.trim()
      : '';
  const safe =
    !token.is_scam &&
    !token.is_suspicious &&
    !token.low_credit_score &&
    (native || !!domain || (fallbackVerified && !entity));
  return { native, safe, domain, entity, network: chain?.name || token.chain };
}

function TokenSecurityInfo({
  token,
  identity,
  loading,
  hiddenBalance = false,
  showExtended,
  onToggleExtended,
}: {
  token: TokenItemWithEntity;
  identity: ReturnType<typeof identityOf>;
  loading: boolean;
  hiddenBalance?: boolean;
  showExtended: boolean;
  onToggleExtended: () => void;
}) {
  const { t } = useTranslation();
  const { native, safe, domain, entity, network } = identity;
  const symbol = getTokenSymbol(token);
  const isBridgeIssuer = Boolean(entity?.bridge_ids?.length);
  const cexList = (entity?.cex_list ?? []).filter((item) =>
    Boolean(item?.name || item?.logo_url)
  );
  const listedSites = (entity?.listed_sites ?? []).filter((item) =>
    Boolean(item?.name || item?.logo_url)
  );
  const rawFdv = Number(entity?.fdv ?? token.fdv ?? 0);
  const fdvText = formatCompactUsd(rawFdv);
  const listed = listedSites[0]?.name;

  const hasTrustProofs = Boolean(
    domain || cexList.length > 0 || listedSites.length > 0 || fdvText
  );
  const canOpenDomain = Boolean(domain && SAFE_DOMAIN_RE.test(domain));

  const assetType = native
    ? t('page.terminal.trade.native')
    : safe && domain
    ? t(
        isBridgeIssuer
          ? 'page.dashboard.tokenDetail.BridgeIssue'
          : 'page.terminal.trade.issued'
      )
    : 'ERC-20';
  const balance = balanceOf(token);

  const isShowingExtended = showExtended && hasTrustProofs;

  return (
    <section className="group/sec max-h-[calc(100dvh-32px)] w-[308px] max-w-[calc(100vw-32px)] overflow-y-auto break-words p-16 font-term text-term-caption-2 text-term-text-foot">
      {/* 二级上下文：紧凑 Token 头部 + 右上角悬停切换视图按钮 */}
      <div className="mb-12 flex items-start justify-between gap-10">
        <div className="flex min-w-0 items-center gap-10">
          {token.logo_url && (
            <img
              src={token.logo_url}
              alt=""
              className="size-32 shrink-0 rounded-full bg-term-card-bg-small object-cover"
            />
          )}
          <div className="min-w-0">
            <div className="truncate text-term-body-16 font-bold text-term-title-1">
              {symbol}
            </div>
            <div className="mt-2 truncate text-term-caption-1 font-normal text-term-text-foot">
              {token.name}
            </div>
          </div>
        </div>
        {hasTrustProofs ? (
          <button
            type="button"
            onClick={onToggleExtended}
            aria-pressed={isShowingExtended}
            className={`shrink-0 cursor-pointer rounded-[6px] border-0 bg-transparent px-6 py-2 font-term text-term-caption-1 font-medium text-term-brand-default outline-none transition-opacity hover:bg-term-card-bg-small hover:text-term-title-1 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-term-brand-default ${
              isShowingExtended
                ? 'opacity-100'
                : 'opacity-0 group-hover/sec:opacity-100 group-focus-within/sec:opacity-100'
            }`}
          >
            {isShowingExtended ? 'Basic info' : 'More info'}
          </button>
        ) : null}
      </div>

      {/* 一级主信息：安全判定结论与依据卡片 */}
      <div
        className={`rounded-term-element border border-solid px-12 py-10 ${
          safe
            ? 'border-term-green-disable/50 bg-term-green-bg-1'
            : 'border-term-orange-disable/50 bg-term-orange-bg-1'
        }`}
      >
        <div className="flex items-center justify-between gap-8">
          <span
            className={`inline-flex items-center gap-6 text-term-body-14 font-bold ${
              safe ? 'text-term-green-default' : 'text-term-orange-default'
            }`}
          >
            <IdentityIcon safe={safe} />
            {t(
              safe
                ? 'page.perps.riskLevel.safe.title'
                : 'page.terminal.trade.caution'
            )}
          </span>
          <span className="shrink-0 text-term-caption-1 font-normal text-term-text-foot">
            {t('page.terminal.trade.identity')}
          </span>
        </div>
        <p
          className="m-0 mt-6 text-term-caption-2 leading-[18px] font-normal text-term-title-1"
          aria-busy={loading && !native}
        >
          {loading && !native ? (
            <Skeleton className="h-16 w-full" />
          ) : safe ? (
            native ? (
              t('page.dashboard.tokenDetail.OriginIssue')
            ) : domain ? (
              t('page.terminal.trade.matched', { domain, network })
            ) : (
              t('page.perps.riskLevel.safe.title')
            )
          ) : (
            <>
              {listed &&
                `${t('page.dashboard.tokenDetail.ListedBy')}: ${listed}. `}
              {t('page.terminal.trade.unverified')}
            </>
          )}
        </p>
      </div>

      {/* 默认展示原型基础字段；点击右上角悬停按钮后切换至 4 项背书字段（空值自动隐藏） */}
      {isShowingExtended ? (
        <dl className="m-0 mt-14 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-12 gap-y-10 border-t border-solid border-term-line pt-12 text-term-caption-1 [&>dd]:m-0 [&>dd]:min-w-0 [&>dd]:text-right [&>dt]:font-normal [&>dt]:text-term-text-foot">
          {domain ? (
            <>
              <dt>
                {isBridgeIssuer
                  ? t('page.dashboard.tokenDetail.BridgeProvider')
                  : t('page.dashboard.tokenDetail.IssuerWebsite')}
              </dt>
              <dd className="flex justify-end">
                {canOpenDomain ? (
                  <button
                    type="button"
                    onClick={() => openInTab(`https://${domain}`, false)}
                    title={domain}
                    className="inline-flex max-w-full cursor-pointer items-center gap-4 border-0 bg-transparent p-0 font-term text-term-caption-1 font-medium text-term-title-1 transition-colors hover:text-term-brand-4 hover:underline"
                  >
                    <span className="truncate">{domain}</span>
                    <ExternalLinkIcon />
                  </button>
                ) : (
                  <span
                    title={domain}
                    className="truncate font-medium text-term-title-1"
                  >
                    {domain}
                  </span>
                )}
              </dd>
            </>
          ) : null}

          {cexList.length > 0 ? (
            <>
              <dt>{t('page.dashboard.tokenDetail.SupportedExchanges')}</dt>
              <dd>
                <SiteLogoStrip items={cexList} />
              </dd>
            </>
          ) : null}

          {listedSites.length > 0 ? (
            <>
              <dt>{t('page.dashboard.tokenDetail.ListedBy')}</dt>
              <dd>
                <SiteLogoStrip items={listedSites} />
              </dd>
            </>
          ) : null}

          {fdvText ? (
            <>
              <dt>FDV</dt>
              <dd className="font-medium text-term-title-1 tabular-nums">
                {fdvText}
              </dd>
            </>
          ) : null}
        </dl>
      ) : (
        <dl className="m-0 mt-14 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-12 gap-y-10 border-t border-solid border-term-line pt-12 text-term-caption-1 [&>dd]:m-0 [&>dd]:text-right [&>dt]:font-normal [&>dt]:text-term-text-foot">
          <dt>
            {t('page.dashboard.assets.TestnetAssetListContainer.addTestnet')}
          </dt>
          <dd className="font-medium text-term-text-body">{network}</dd>
          <dt>{t('page.terminal.trade.assetType')}</dt>
          <dd className="font-medium text-term-text-body">{assetType}</dd>
          <dt>{t('page.perpsPro.userInfo.assets.columnAvailable')}</dt>
          <dd className="font-medium text-term-text-body tabular-nums">
            {hiddenBalance
              ? '••••'
              : `${
                  balance.isFinite() ? formatSwapAmount(balance) : '—'
                } ${symbol}`}
          </dd>
          {!native && (
            <>
              <dt>{t('page.signTx.contractAddress')}</dt>
              <dd className="select-all break-all font-mono font-normal text-term-text-foot">
                {token.id}
              </dd>
            </>
          )}
        </dl>
      )}
    </section>
  );
}

export function TokenSecurity({
  token,
  fallbackVerified = false,
  hiddenBalance = false,
  placement = 'right',
}: {
  token: TokenItemWithEntity;
  fallbackVerified?: boolean;
  hiddenBalance?: boolean;
  placement?: PopoverProps['placement'];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [showExtended, setShowExtended] = useState(false);

  useEffect(() => {
    if (!open) {
      setShowExtended(false);
    }
  }, [open, token.chain, token.id]);
  const initial = identityOf(token, token.identity, fallbackVerified);
  const query = useQuery({
    ...openapiQueryOptions('getTokenEntity', [token.id, token.chain], {
      chainId: token.chain,
    }),
    enabled: open && !initial.entity,
    staleTime: 60000,
    retry: false,
  });
  const identity = query.data
    ? identityOf(token, query.data, fallbackVerified)
    : initial;
  return (
    <Popover
      trigger={['hover', 'focus', 'click']}
      placement={placement}
      arrow={false}
      open={open}
      onOpenChange={setOpen}
      destroyOnHidden
      getPopupContainer={(node) => node.closest('dialog') || document.body}
      classNames={{
        root: 'filter-none',
        container:
          'overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-pop p-0 shadow-term-pop',
      }}
      content={
        <TokenSecurityInfo
          token={token}
          identity={identity}
          loading={query.isFetching && !query.data}
          hiddenBalance={hiddenBalance}
          showExtended={showExtended}
          onToggleExtended={() => setShowExtended((prev) => !prev)}
        />
      }
    >
      <button
        type="button"
        aria-label={`${getTokenSymbol(token)} · ${t(
          'page.terminal.trade.identity'
        )}`}
        aria-expanded={open}
        className="grid size-24 shrink-0 cursor-pointer place-items-center rounded-term-element focus-visible:outline-2 focus-visible:outline-term-brand-default"
      >
        <IdentityIcon safe={identity.safe} />
      </button>
    </Popover>
  );
}
