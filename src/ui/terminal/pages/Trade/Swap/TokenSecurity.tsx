import React, { useState } from 'react';
import { Popover } from 'antd';
import { useQuery } from '@tanstack/react-query';
import type {
  TokenEntityDetail,
  TokenItemWithEntity,
} from '@rabby-wallet/rabby-api/dist/types';
import { useTranslation } from 'react-i18next';
import { findChainByServerID } from '@/utils/chain';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import { getTokenSymbol } from '@/ui/utils/token';
import { balanceOf, formatSwapAmount } from './quotes';
import { Skeleton } from './Skeleton';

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
  const domain = entity?.is_domain_verified === true && entity.domain_id;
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
}: {
  token: TokenItemWithEntity;
  identity: ReturnType<typeof identityOf>;
  loading: boolean;
  hiddenBalance?: boolean;
}) {
  const { t } = useTranslation();
  const { native, safe, domain, entity, network } = identity;
  const symbol = getTokenSymbol(token);
  const listed = entity?.listed_sites?.[0]?.name;
  const assetType = native
    ? t('page.terminal.trade.native')
    : safe && domain
    ? t(
        entity?.bridge_ids?.length
          ? 'page.dashboard.tokenDetail.BridgeIssue'
          : 'page.terminal.trade.issued'
      )
    : 'ERC-20';
  const balance = balanceOf(token);
  return (
    <section className="max-h-[calc(100dvh-32px)] w-[294px] max-w-[calc(100vw-32px)] overflow-y-auto break-words p-16 font-term text-term-caption-2 text-term-text-body">
      <div className="mb-16 flex items-center gap-12">
        {token.logo_url && (
          <img
            src={token.logo_url}
            alt=""
            className="size-[42px] shrink-0 rounded-full"
          />
        )}
        <div className="min-w-0">
          <div className="truncate text-term-title-20 font-bold text-term-title-1">
            {symbol}
          </div>
          <div className="mt-4 truncate">{token.name}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 items-center gap-6 text-term-caption-1">
        {t('page.terminal.trade.identity')}
        <span
          className={`flex items-center gap-4 font-medium ${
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
      </div>
      <p className="mt-6 mb-18 text-term-title-1" aria-busy={loading}>
        {loading ? (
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
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-12 gap-y-14 border-t border-solid border-term-line pt-14 [&>dd]:m-0 [&>dd]:text-right [&>dd]:text-term-title-1">
        <dt>
          {t('page.dashboard.assets.TestnetAssetListContainer.addTestnet')}
        </dt>
        <dd>{network}</dd>
        <dt>{t('page.terminal.trade.assetType')}</dt>
        <dd>{assetType}</dd>
        <dt>{t('page.perpsPro.userInfo.assets.columnAvailable')}</dt>
        <dd>
          {hiddenBalance
            ? '••••'
            : `${
                balance.isFinite() ? formatSwapAmount(balance) : '—'
              } ${symbol}`}
        </dd>
        {!native && (
          <>
            <dt>{t('page.signTx.contractAddress')}</dt>
            <dd className="break-all font-mono text-term-caption-1">
              {token.id}
            </dd>
          </>
        )}
      </dl>
    </section>
  );
}

export function TokenSecurity({
  token,
  fallbackVerified = false,
  hiddenBalance = false,
}: {
  token: TokenItemWithEntity;
  fallbackVerified?: boolean;
  hiddenBalance?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const initial = identityOf(token, token.identity, fallbackVerified);
  const query = useQuery({
    ...openapiQueryOptions('getTokenEntity', [token.id, token.chain], {
      chainId: token.chain,
    }),
    enabled: open && !initial.native && !initial.entity,
    staleTime: 60000,
    retry: false,
  });
  const identity = query.data
    ? identityOf(token, query.data, fallbackVerified)
    : initial;
  return (
    <Popover
      trigger={['hover', 'focus', 'click']}
      placement="right"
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
