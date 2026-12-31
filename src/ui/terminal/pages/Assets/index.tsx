import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/ui/utils/cn';
import { NetworkDialog } from '../../components/NetworkDialog';
import { MORE_PATH } from '../../routes';
import { useSpot } from '../../support/spot';
import { ActivityCard } from './components/Activity/ActivityCard';
import { PendingTxsDialog } from './components/Activity/PendingTxsDialog';
import { BalanceCard } from './components/Balance/BalanceCard';
import type { TerminalHistoryRow } from './components/History/bridgeHistoryAdapter';
import { HistoryCard } from './components/History/HistoryCard';
import { TxDetailDialog } from './components/History/TxDetailDialog';
import { HoldingsCard } from './components/Holdings/HoldingsCard';
import { ProtocolDetailPane } from './components/Holdings/ProtocolDetailPane';
import { TokenDetailPane } from './components/Holdings/TokenDetailPane';
import { SyncLabFloatingWidget } from './components/Lab/SyncLabFloatingWidget';
import { useAssetsPageController } from './hooks/useAssetsPageController';

const IS_SYNC_LAB_ENABLED = Boolean(process.env.DEBUG);

/**
 * The Assets page (`/terminal.html#/assets`):
 * 2:1 grid matching the Rabby Web 2026 design (Balance + Activity on top row,
 * Holdings [Tokens/DeFi] + Transaction History on bottom row), backed by the
 * 4-layer transaction-history event-driven asset consistency engine.
 */
const AssetsPage = () => {
  const { t } = useTranslation();
  const ctrl = useAssetsPageController();
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<TerminalHistoryRow | null>(null);

  const {
    setIsFilterScam,
    setSelectedChainEnum,
    manualCheckHistory,
    manualFullRefresh,
  } = ctrl;
  const handleOpenReceive = useCallback(() => setReceiveOpen(true), []);
  const handleOpenNetwork = useCallback(() => setNetworkOpen(true), []);
  const handleCloseNetwork = useCallback(() => setNetworkOpen(false), []);
  const handleOpenPending = useCallback(() => setPendingOpen(true), []);
  const handleClosePending = useCallback(() => setPendingOpen(false), []);
  const handleClearChain = useCallback(() => setSelectedChainEnum(undefined), [
    setSelectedChainEnum,
  ]);
  const handleCloseTxDetail = useCallback(() => setSelectedTx(null), []);
  const handleToggleFilterScam = useCallback(
    () => setIsFilterScam((prev) => !prev),
    [setIsFilterScam]
  );
  const handleCheckNow = useCallback(() => {
    void manualCheckHistory();
  }, [manualCheckHistory]);
  const handleFullRefresh = useCallback(() => {
    void manualFullRefresh();
  }, [manualFullRefresh]);

  // Close all open modals on lock, password reset, or account switch so
  // pre-lock or previous-account dialogs never linger over the next session.
  useEffect(() => {
    setReceiveOpen(false);
    setNetworkOpen(false);
    setPendingOpen(false);
    setSelectedTx(null);
  }, [ctrl.unlocked, ctrl.sessionKey]);

  // An answer in the conversation with the team can lead to these dialogs.
  const hasAccount = Boolean(ctrl.unlocked && ctrl.account);
  useSpot('assets#pending', handleOpenPending, hasAccount);
  useSpot('assets#receive', handleOpenReceive, hasAccount);

  // Strict session gate: never render cached assets or keep modals open while locked/unbooted.
  if (!ctrl.unlocked) {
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

  if (ctrl.accountReadyAfterUnlock && !ctrl.account) {
    return (
      <div className="grid flex-1 place-items-center font-term">
        <div className="max-w-[380px] rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-24 text-center">
          <h2 className="m-0 text-term-subtitle-18 font-bold text-term-title-1">
            {t('page.terminal.assets.noAccountTitle')}
          </h2>
          <Link
            to={`${MORE_PATH}/add-wallet`}
            className="mt-16 inline-flex h-[40px] items-center justify-center rounded-term-card bg-term-brand-default px-18 text-term-body-14 font-bold text-term-title-1 hover:opacity-90"
          >
            {t('page.terminal.assets.addWalletCta')}
          </Link>
        </div>
      </div>
    );
  }

  const address = ctrl.account?.address || '';
  const resetTokenExpandKey = `${ctrl.sessionKey || ''}:${
    ctrl.selectedChainEnum || 'all'
  }`;
  const isDetailOpen = Boolean(
    ctrl.selectedToken || ctrl.selectedProtocolSelection
  );

  return (
    <div className="grid min-h-0 flex-[1_1_0px] grid-cols-12 grid-rows-[minmax(172px,1fr)_minmax(360px,3fr)] gap-16 font-term">
      <BalanceCard
        className="col-span-8"
        balance={ctrl.balance}
        isLoading={ctrl.isBalanceLoading || ctrl.isBootstrapping}
        chartData={ctrl.chartData}
        hiddenBalance={ctrl.hiddenBalance}
        onToggleHidden={ctrl.toggleHiddenBalance}
        receiveOpen={receiveOpen}
        onReceiveOpenChange={setReceiveOpen}
        receiveAddress={address}
        receiveAccountName={ctrl.account?.alianName}
        receiveAccountType={ctrl.account?.type}
      />

      <ActivityCard
        className="col-span-4"
        pendingCount={ctrl.pendingCount}
        onOpenPending={handleOpenPending}
      />

      {/* Keep a single persistent container across 2-col <-> 3-col transitions so
          HoldingsCard (expanded small-asset fold + scroll) and HistoryCard never remount. */}
      <div
        className={cn(
          'col-span-12 grid min-h-0 min-w-0',
          isDetailOpen
            ? 'grid-cols-[minmax(260px,26%)_minmax(0,1fr)_minmax(280px,28%)] overflow-hidden rounded-[16px] border border-solid border-term-line-card-lg bg-term-card-bg-large'
            : 'grid-cols-12 gap-16'
        )}
      >
        <HoldingsCard
          className={isDetailOpen ? undefined : 'col-span-8'}
          activeTab={ctrl.holdingTab}
          tokens={ctrl.tokens}
          allDisplayTokens={ctrl.allDisplayTokens}
          totalCoreTokenUsdValue={ctrl.coreDisplayTokensUsdTotal}
          resetTokenExpandKey={resetTokenExpandKey}
          isTokensLoading={ctrl.isTokensLoading || ctrl.isBootstrapping}
          protocols={ctrl.protocols}
          allProtocolsCount={ctrl.allProtocols.length}
          totalProtocolsNetWorth={ctrl.displayProtocolsNetWorth}
          isProtocolsLoading={ctrl.isProtocolsLoading || ctrl.isBootstrapping}
          selectedChain={ctrl.selectedChain}
          hiddenBalance={ctrl.hiddenBalance}
          recentUpdatedChains={ctrl.recentUpdatedChains}
          recentUpdatedProtocolIds={ctrl.recentUpdatedProtocolIds}
          compact={isDetailOpen}
          embedded={isDetailOpen}
          selectedTokenKey={ctrl.selectedTokenKey}
          selectedProtocolKey={ctrl.selectedProtocolKey}
          onChangeTab={ctrl.setHoldingTab}
          onSelectToken={ctrl.selectToken}
          onSelectProtocolPosition={ctrl.selectProtocolPosition}
          onOpenNetworkDialog={handleOpenNetwork}
          onClearChain={handleClearChain}
        />

        {ctrl.selectedToken ? (
          <TokenDetailPane
            key={ctrl.sessionKey || ''}
            account={ctrl.account ?? undefined}
            onRefresh={ctrl.manualFullRefresh}
            token={ctrl.selectedToken}
            hiddenBalance={ctrl.hiddenBalance}
          />
        ) : ctrl.selectedProtocolSelection ? (
          <ProtocolDetailPane
            project={ctrl.selectedProtocolSelection.project}
            portfolio={ctrl.selectedProtocolSelection.portfolio}
            hiddenBalance={ctrl.hiddenBalance}
          />
        ) : null}

        <HistoryCard
          className={isDetailOpen ? undefined : 'col-span-4'}
          history={ctrl.historyRows}
          isLoading={ctrl.isHistoryLoading || ctrl.isBootstrapping}
          hiddenBalance={ctrl.hiddenBalance}
          selectedChainKey={
            isDetailOpen
              ? ctrl.selectedTokenKey ||
                ctrl.selectedProtocolKey ||
                ctrl.selectedChainEnum
              : ctrl.selectedChainEnum
          }
          selectedChainName={
            !isDetailOpen ? ctrl.selectedChain?.name : undefined
          }
          hasOtherChainHistory={ctrl.hasAnyHistory}
          txTriggersById={ctrl.txTriggersById}
          mode={isDetailOpen ? 'related' : 'all'}
          embedded={isDetailOpen}
          emptyRelatedText={
            ctrl.selectedProtocolSelection
              ? t('page.terminal.assets.noPositionHistory')
              : t('page.terminal.assets.noTokenHistory')
          }
          onCloseRelated={isDetailOpen ? ctrl.clearSelectedDetail : undefined}
          onClearChain={handleClearChain}
          onVisibleRangeChange={ctrl.onBridgeHistoryRangeChanged}
          onSelectTx={setSelectedTx}
        />
      </div>

      {networkOpen ? (
        <NetworkDialog
          value={ctrl.selectedChainEnum}
          address={address}
          allowAll
          defaultSortMode="balance"
          balancesMap={ctrl.chainBalancesMap}
          hiddenBalance={ctrl.hiddenBalance}
          onSelect={(chain) => ctrl.setSelectedChainEnum(chain.enum)}
          onSelectAll={() => ctrl.setSelectedChainEnum(undefined)}
          onClose={handleCloseNetwork}
        />
      ) : null}

      {pendingOpen && address ? (
        <PendingTxsDialog
          address={address}
          accountName={ctrl.account?.alianName}
          pendingGroups={ctrl.pendingGroups}
          onClose={handleClosePending}
        />
      ) : null}

      {selectedTx ? (
        <TxDetailDialog
          row={selectedTx}
          accountAddress={address}
          hiddenBalance={ctrl.hiddenBalance}
          triggeredInfo={
            IS_SYNC_LAB_ENABLED
              ? selectedTx.kind === 'tx'
                ? ctrl.txTriggersById[selectedTx.item._id]
                : (selectedTx.anchorTx &&
                    ctrl.txTriggersById[selectedTx.anchorTx._id]) ||
                  (selectedTx.sourceTx &&
                    ctrl.txTriggersById[selectedTx.sourceTx._id])
              : undefined
          }
          onClose={handleCloseTxDetail}
        />
      ) : null}

      {IS_SYNC_LAB_ENABLED ? (
        <SyncLabFloatingWidget
          address={address}
          capabilities={ctrl.capabilities}
          balance={ctrl.balance}
          localEvmAssetsSum={ctrl.localEvmAssetsSum}
          isFilterScam={ctrl.isFilterScam}
          onToggleFilterScam={handleToggleFilterScam}
          onCheckNow={handleCheckNow}
          onFullRefresh={handleFullRefresh}
          onTogglePolling={ctrl.togglePolling}
        />
      ) : null}
    </div>
  );
};

export default AssetsPage;
