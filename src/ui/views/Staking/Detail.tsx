import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Empty, message } from 'antd';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import type { Hex } from 'viem';

import {
  buildUniv3CollectTx,
  encodeUniv3Collect,
  encodeUniv3Multicall,
  resolveUniv3PoolEntryWithClient,
} from '@rabby-wallet/staking-sdk';
import type {
  StakingPool as SdkStakingPool,
  StakingTxBuildResult,
  Univ3PoolKey,
} from '@rabby-wallet/staking-sdk';

import { PageHeader } from '@/ui/component';
import { MINI_SIGN_ERROR } from '@/ui/component/MiniSignV2/state/SignatureManager';
import { useRabbySelector } from '@/ui/store';
import { useWallet } from '@/ui/utils';
import { findChainByServerID } from '@/utils/chain';

import { Erc4626ActionModal } from './components/Erc4626ActionModal';
import { LpActionModal } from './components/LpActionModal';
import { AboutTab } from './components/DetailAboutSection';
import {
  PortfolioTab,
  getActionSupported,
} from './components/DetailPortfolioSection';
import type { StakingAction } from './components/DetailPortfolioSection';
import { SecurityTab } from './components/DetailSecuritySection';
import { DetailSummary } from './components/DetailSummarySection';
import { getDisplayProtocol } from './components/ListSections';
import { useStakingPendingActions } from './hooks/useStakingPendingActions';
import type { StakingUniv3RangeBps } from './hooks/useStakingPendingActions';
import { useStakingPositionSummary } from './hooks/useStakingPositionSummary';
import type { StakingPositionItem } from './hooks/useStakingPositionSummary';
import type {
  StakingPool,
  StakingPoolCurveMetric,
  StakingProtocol,
} from './types';
import { useStakingMiniSign } from './hooks/useStakingMiniSign';
import {
  getListedStakingPool,
  stakingCurveQueryOptions,
  stakingFiltersQueryOptions,
  stakingPoolQueryOptions,
} from './queries';
import { normalizeStakingPoolToPoolKey } from './utils/poolKey';
import {
  buildStakingMiniSignTxs,
  createStakingReadContractClient,
  getStakingMainTxHash,
} from './utils/tx';
import {
  hasStakingPortfolioData,
  shouldShowStakingPortfolio,
} from './utils/portfolioVisibility';
import './style.css';

type DetailTab = 'portfolio' | 'about' | 'security';
type Erc4626Action = 'deposit' | 'withdraw';
type LpAction = 'deposit' | 'withdraw' | 'claim';

interface PendingLpAction {
  action: LpAction;
  position?: StakingPositionItem | null;
  claimPositions?: StakingPositionItem[];
}

const getPoolIdFromSearch = (search: string) => {
  const value = new URLSearchParams(search).get('pool_id');
  return value || undefined;
};

const toSdkPool = (pool: StakingPool) => (pool as unknown) as SdkStakingPool;

const StakingDetail = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const wallet = useWallet();
  const queryClient = useQueryClient();
  const account = useRabbySelector((state) => state.account.currentAccount);
  const bottomActionEndRef = useRef<HTMLDivElement>(null);
  const [bottomActionStuck, setBottomActionStuck] = useState(false);
  const poolId = useMemo(() => getPoolIdFromSearch(location.search), [
    location.search,
  ]);
  const [metric, setMetric] = useState<StakingPoolCurveMetric>('tvl');
  const [pickedTab, setPickedTab] = useState<{ key: string; tab: DetailTab }>();
  const [erc4626Action, setErc4626Action] = useState<Erc4626Action | null>(
    null
  );
  const [lpAction, setLpAction] = useState<PendingLpAction | null>(null);
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [localUniv3TokenIds, setLocalUniv3TokenIds] = useState<string[]>([]);
  const [localUniv3Ranges, setLocalUniv3Ranges] = useState<
    Record<string, StakingUniv3RangeBps>
  >({});
  const { data: filters } = useQuery(
    stakingFiltersQueryOptions(account?.address)
  );
  const {
    data: pool,
    isPlaceholderData,
    isFetching: detailFetching,
    error: detailError,
    refetch: refetchDetail,
  } = useQuery({
    ...stakingPoolQueryOptions(account?.address, poolId),
    placeholderData: () =>
      getListedStakingPool(queryClient, account?.address, poolId),
  });
  const {
    data: curve = [],
    isPending: curvePending,
    error: curveError,
  } = useQuery(stakingCurveQueryOptions(poolId, metric));

  const protocolMap = useMemo(
    () =>
      (filters?.protocols || []).reduce<Record<string, StakingProtocol>>(
        (result, protocol) => {
          result[protocol.id] = protocol;
          return result;
        },
        {}
      ),
    [filters?.protocols]
  );

  const visualPool = useMemo(
    () =>
      pool
        ? { ...pool, protocol: getDisplayProtocol(pool, protocolMap) }
        : undefined,
    [pool, protocolMap]
  );
  // Positions, pending actions and every action wait for the real detail.
  const loadedPool = isPlaceholderData ? undefined : visualPool;
  const {
    data: positionSummary,
    loading: positionLoading,
    error: positionError,
    mutate: setPositionSummary,
  } = useStakingPositionSummary(loadedPool, account, localUniv3TokenIds);

  const handleMintedUniv3TokenId = useCallback(
    (tokenId: string, range?: StakingUniv3RangeBps) => {
      setLocalUniv3TokenIds((prev) =>
        prev.includes(tokenId) ? prev : [...prev, tokenId]
      );
      if (range) {
        setLocalUniv3Ranges((prev) => ({
          ...prev,
          [tokenId]: range,
        }));
      }
    },
    []
  );

  const { pendingActions, addPendingAction } = useStakingPendingActions({
    pool: loadedPool,
    account,
    positionSummary,
    extraTokenIds: localUniv3TokenIds,
    onPositionSummary: setPositionSummary,
    onMintedUniv3TokenId: handleMintedUniv3TokenId,
  });
  const { sign: signClaim } = useStakingMiniSign({
    account,
    chainServerId: visualPool?.chain_id || 'eth',
  });

  useEffect(() => {
    setLocalUniv3TokenIds([]);
    setLocalUniv3Ranges({});
  }, [account?.address, poolId]);

  const hasPortfolioData = hasStakingPortfolioData(positionSummary);
  const hasActivePendingAction = pendingActions.some(
    (pending) => pending.status === 'pending'
  );

  const shouldShowPortfolio = shouldShowStakingPortfolio({
    backendIsHolding: !!visualPool?.is_holding,
    hasActivePendingAction,
    hasPortfolioData,
    positionSummaryLoaded: !!positionSummary && !positionLoading,
    positionSummaryError: !!positionError,
  });

  // The portfolio opens first when it shows; a picked tab lasts until the
  // pool or the portfolio's visibility changes.
  const tabs: DetailTab[] = shouldShowPortfolio
    ? ['portfolio', 'about', 'security']
    : ['about', 'security'];
  const tabsKey = `${visualPool?.id}:${shouldShowPortfolio}`;
  const displayedTab = pickedTab?.key === tabsKey ? pickedTab.tab : tabs[0];
  const showBottomAction = !!visualPool && !shouldShowPortfolio;

  useEffect(() => {
    if (detailError) {
      message.error(t('page.staking.error.failedLoadPool'));
    } else if (curveError) {
      message.error(t('page.staking.error.failedLoadChart'));
    }
  }, [curveError, detailError, t]);

  // The deposit bar is sticky; it gets a top border while content scrolls
  // under it, i.e. while the end of its natural place is out of view.
  useEffect(() => {
    const end = bottomActionEndRef.current;
    if (!showBottomAction || !end) {
      return;
    }
    const observer = new IntersectionObserver(([entry]) =>
      setBottomActionStuck(!entry.isIntersecting)
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [showBottomAction]);

  const handleDirectClaim = useCallback(
    async (
      position?: StakingPositionItem,
      claimPositions?: StakingPositionItem[]
    ) => {
      if (
        !account ||
        !visualPool ||
        visualPool.type !== 'univ3' ||
        claimSubmitting
      ) {
        return;
      }

      const claimTargets = position?.raw?.univ3
        ? [position]
        : (claimPositions || []).filter((item) => item.raw?.univ3);
      if (!claimTargets.length) {
        message.error(t('page.staking.actionModal.noClaimableRewards'));
        return;
      }

      try {
        setClaimSubmitting(true);
        const chainInfo = findChainByServerID(visualPool.chain_id);
        if (!chainInfo) {
          throw new Error(t('page.staking.actionModal.unsupportedChain'));
        }

        const client = createStakingReadContractClient({
          wallet,
          chainServerId: visualPool.chain_id,
          account,
        });
        const key = normalizeStakingPoolToPoolKey(visualPool) as Univ3PoolKey;
        const univ3Entry = await resolveUniv3PoolEntryWithClient({
          key,
          client,
        });
        const common = {
          pool: toSdkPool(visualPool),
          from: account.address,
          receiver: account.address,
          evmChainId: chainInfo.id,
          addressBook: [univ3Entry],
        };
        let buildResult: StakingTxBuildResult;

        if (claimTargets.length === 1) {
          const raw = claimTargets[0].raw!.univ3!;
          buildResult = buildUniv3CollectTx({
            ...common,
            tokenId: raw.tokenId,
            position: {
              token0: raw.token0,
              token1: raw.token1,
              fee: raw.fee,
            },
          });
        } else {
          const calls = claimTargets.map((item) =>
            encodeUniv3Collect({
              tokenId: item.raw!.univ3!.tokenId,
              receiver: account.address,
            })
          );
          buildResult = {
            tx: {
              from: account.address as `0x${string}`,
              to: univ3Entry.nonfungiblePositionManager,
              data: encodeUniv3Multicall(calls as Hex[]),
              value: '0x0',
              chainId: chainInfo.id,
            },
            meta: {
              poolId: visualPool.id,
              chainId: visualPool.chain_id,
              type: visualPool.type,
              protocolId: visualPool.protocol.id,
              addressVerification: univ3Entry.verification,
            },
          };
        }

        const { txs } = await buildStakingMiniSignTxs({
          wallet,
          chainServerId: visualPool.chain_id,
          evmChainId: chainInfo.id,
          account,
          buildResult,
        });
        const hashes = await signClaim({
          txs,
          trigger: t('page.staking.actions.claim'),
          logo: visualPool.protocol.logo_url,
        });
        const hash = getStakingMainTxHash(hashes);

        if (hash) {
          addPendingAction({
            hash,
            action: 'claim',
            positionId: position?.id,
            claimPositionIds: position
              ? undefined
              : claimTargets.map((item) => item.id),
          });
        }
      } catch (error) {
        if (
          error === MINI_SIGN_ERROR.USER_CANCELLED ||
          error === MINI_SIGN_ERROR.CANT_PROCESS
        ) {
          return;
        }
        console.error('staking claim action error', error);
        message.error(
          t('page.staking.actionModal.submitFailed', {
            action: t('page.staking.actions.claim').toLowerCase(),
          })
        );
      } finally {
        setClaimSubmitting(false);
      }
    },
    [
      account,
      addPendingAction,
      claimSubmitting,
      signClaim,
      t,
      visualPool,
      wallet,
    ]
  );

  const handleAction = (
    action: StakingAction,
    position?: StakingPositionItem
  ) => {
    if (!visualPool || isPlaceholderData) {
      return;
    }

    if (visualPool.type === 'erc4626' && action !== 'claim') {
      setErc4626Action(action);
      return;
    }

    if (visualPool.type === 'univ2' || visualPool.type === 'univ3') {
      if (visualPool.type === 'univ3' && action === 'claim') {
        handleDirectClaim(position);
        return;
      }

      setLpAction({ action, position });
      return;
    }

    message.info(t('page.staking.detail.unsupportedAction'));
  };

  const actionDisabled =
    !account || !loadedPool || !getActionSupported(loadedPool, 'deposit');

  return (
    <div className="staking-detail-page min-h-screen bg-r-neutral-bg1 text-r-neutral-title1">
      <PageHeader
        fixed
        contentClassName="switch-account thin-header h-[60px] mb-0"
        wrapperClassName="bg-r-neutral-bg1"
        forceShowBack
      >
        {t('page.staking.title')}
      </PageHeader>

      {detailFetching && !visualPool ? (
        <div className="px-[20px] py-[10px]">
          <div className="staking-detail-loading-skeleton h-[44px] w-[180px] rounded-[8px]" />
          <div className="staking-detail-loading-skeleton mt-[16px] h-[24px] w-full rounded-[8px]" />
          <div className="staking-detail-loading-skeleton mt-[16px] h-[96px] w-[360px] rounded-[8px]" />
        </div>
      ) : visualPool ? (
        <>
          <div className="staking-detail-main">
            <DetailSummary
              pool={visualPool}
              curve={curve}
              curveLoading={curvePending}
              metric={metric}
              setMetric={setMetric}
            />

            <div className="mt-[0px] bg-r-neutral-bg1">
              <div
                className={clsx(
                  'staking-tabs',
                  tabs.length === 3 && 'is-three'
                )}
              >
                {tabs.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    className={clsx(
                      'staking-tab-item',
                      displayedTab === tab && 'is-active'
                    )}
                    onClick={() => setPickedTab({ key: tabsKey, tab })}
                  >
                    {t(`page.staking.tabs.${tab}`)}
                    {displayedTab === tab ? (
                      <span className="staking-tab-line" />
                    ) : null}
                  </button>
                ))}
              </div>
              <div className="pt-[20px]">
                {displayedTab === 'portfolio' ? (
                  <PortfolioTab
                    pool={visualPool}
                    accountReady={!!account}
                    summary={positionSummary}
                    loading={positionLoading || isPlaceholderData}
                    error={positionError}
                    pendingActions={pendingActions}
                    univ3PositionRanges={localUniv3Ranges}
                    onAction={handleAction}
                  />
                ) : null}
                {displayedTab === 'about' ? (
                  <AboutTab pool={visualPool} loading={isPlaceholderData} />
                ) : null}
                {displayedTab === 'security' ? (
                  <SecurityTab pool={visualPool} />
                ) : null}
              </div>
            </div>
          </div>

          {showBottomAction ? (
            <>
              <div
                className={clsx(
                  'staking-bottom-action',
                  bottomActionStuck && 'has-divider'
                )}
              >
                <button
                  type="button"
                  className="staking-primary-action"
                  disabled={actionDisabled}
                  onClick={() => handleAction('deposit')}
                >
                  {t('page.staking.actions.deposit')}
                </button>
              </div>
              <div ref={bottomActionEndRef} />
            </>
          ) : null}

          {account && erc4626Action ? (
            <Erc4626ActionModal
              visible={!!erc4626Action}
              action={erc4626Action}
              pool={visualPool}
              account={account}
              onCancel={() => setErc4626Action(null)}
              onSubmitted={({ hash }) => {
                addPendingAction({
                  hash,
                  action: erc4626Action,
                });
                setErc4626Action(null);
              }}
            />
          ) : null}

          {account && lpAction ? (
            <LpActionModal
              visible={!!lpAction}
              action={lpAction.action}
              pool={visualPool}
              account={account}
              position={lpAction.position}
              claimPositions={lpAction.claimPositions}
              onCancel={() => setLpAction(null)}
              onSubmitted={({ hash, expectedBurnTokenId, univ3Range }) => {
                addPendingAction({
                  hash,
                  action: lpAction.action,
                  positionId: lpAction.position?.id,
                  claimPositionIds: lpAction.claimPositions?.map(
                    (position) => position.id
                  ),
                  expectedBurnTokenId,
                  univ3Range,
                });
                setLpAction(null);
              }}
            />
          ) : null}
        </>
      ) : detailError ? (
        <div className="pt-[56px] flex flex-col items-center">
          <Empty description={t('page.staking.error.failedLoadPool')} />
          <Button className="mt-[12px]" onClick={() => refetchDetail()}>
            {t('page.staking.actions.retry')}
          </Button>
        </div>
      ) : (
        <div className="pt-[56px]">
          <Empty description={t('page.staking.detail.poolNotFound')} />
        </div>
      )}
    </div>
  );
};

export default StakingDetail;
