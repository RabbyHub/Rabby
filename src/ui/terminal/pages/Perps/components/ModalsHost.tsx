import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTerminalPerpsStore as store } from '../store';
import { LocalModal, usePerpsNav } from '../hooks/useTerminalPerpsModalNav';
import { PerpsPopupAction } from '../types';
import { DepositWithdrawModal } from './modals/DepositWithdrawModal';
import { SpotSwapModal } from './modals/SpotSwapModal';
import { EnableUnifiedAccountModal } from './modals/EnableUnifiedAccountModal';
import { TransferToPerpsModal } from './modals/TransferToPerpsModal';
import { EditMarginModal } from './modals/EditMarginModal';
import { PositionTpSlModal } from './modals/PositionTpSlModal';
import { usePositionMarket } from './modals/PositionSummary';
import { PerpsSettingsDrawer } from './modals/PerpsSettingsDrawer';
import { ClosePositionModal, CloseAllModal } from './modals/ClosePositionModal';
import { LeverageModal } from './modals/LeverageModal';
import { MarginModeModal } from './modals/MarginModeModal';
import { PerpsDialog } from './modals/PerpsDialog';
import { Warning } from './modals/controls';

const popupTitles = {
  deposit: 'deposit',
  withdraw: 'withdraw',
  swap: 'PerpsSpotSwap.title',
  'enable-unified': 'EnableUnifiedAccount.title',
  'transfer-to-perps': 'PerpsTransferToPerps.title',
};
const localTitles = {
  closeAll: 'userInfo.positionInfo.confirmCloseAllTitle',
  leverage: 'leverage.title',
  marginMode: 'marginMode.title',
  closePosition: 'userInfo.positionInfo.closePosition',
  editMargin: 'editMargin.title',
  positionTpSl: 'positionTpSl.title',
  settingsDrawer: 'statusBar.settings',
};
const body =
  'grid min-w-0 gap-14 overflow-auto p-20 font-term text-term-body-14 text-term-title-1';

function FundingContent({ action }: { action: PerpsPopupAction }) {
  switch (action) {
    case 'deposit':
    case 'withdraw':
      return <DepositWithdrawModal action={action} />;
    case 'swap':
      return <SpotSwapModal />;
    case 'enable-unified':
      return <EnableUnifiedAccountModal />;
    case 'transfer-to-perps':
      return <TransferToPerpsModal />;
  }
}

function PositionContent({
  modal,
}: {
  modal: Extract<LocalModal, { position: unknown }>;
}) {
  const { coin, szi } = modal.position;
  const market = usePositionMarket(coin);
  const position = store(
    (s) =>
      s.clearinghouseState?.assetPositions.find((p) => p.position.coin === coin)
        ?.position
  );
  if (
    !position ||
    position.szi !== szi ||
    position.entryPx !== modal.position.entryPx ||
    !(Number(market?.markPx) > 0)
  )
    return (
      <Warning>
        Position or market data changed. Reopen this dialog to review the latest
        values.
      </Warning>
    );
  switch (modal.type) {
    case 'editMargin':
      return <EditMarginModal position={position} market={market} />;
    case 'positionTpSl':
      return (
        <PositionTpSlModal
          position={position}
          market={market}
          partial={modal.partial}
        />
      );
    case 'closePosition':
      return (
        <ClosePositionModal
          position={position}
          market={market}
          type={modal.mode}
        />
      );
  }
}

function LocalContent({
  modal,
}: {
  modal: Exclude<LocalModal, { type: 'settingsDrawer' }>;
}) {
  if ('position' in modal) return <PositionContent modal={modal} />;
  switch (modal.type) {
    case 'closeAll':
      return <CloseAllModal snapshot={modal.snapshot} />;
    case 'leverage':
      return <LeverageModal {...modal} />;
    case 'marginMode':
      return <MarginModeModal {...modal} />;
  }
}

export function PerpsModalsHost() {
  const { t } = useTranslation();
  const {
    modal,
    closeModal,
    actions,
    closePerpsPopup,
    source,
    target,
    disableSwitch,
  } = usePerpsNav();

  return (
    <>
      {actions.map((action, i) => (
        <PerpsDialog
          key={i + action}
          customHeader
          widthClass="w-[400px]"
          title={t('page.perps.' + popupTitles[action])}
          onClose={closePerpsPopup}
        >
          <FundingContent
            key={
              action === 'swap'
                ? [source, target, disableSwitch].join('/')
                : action
            }
            action={action}
          />
        </PerpsDialog>
      ))}
      {modal &&
        (modal.type === 'settingsDrawer' ? (
          <PerpsSettingsDrawer key="settingsDrawer" onClose={closeModal} />
        ) : (
          <PerpsDialog
            customHeader={
              modal.type === 'positionTpSl' ||
              modal.type === 'editMargin' ||
              modal.type === 'leverage' ||
              modal.type === 'marginMode'
            }
            widthClass={
              modal.type === 'editMargin' ||
              modal.type === 'leverage' ||
              modal.type === 'marginMode'
                ? 'w-[400px]'
                : undefined
            }
            anchorElement={
              'anchorElement' in modal ? modal.anchorElement : undefined
            }
            title={t(
              'page.perpsPro.' +
                (modal.type === 'closePosition' && modal.mode === 'reverse'
                  ? 'userInfo.positionInfo.reversePosition'
                  : localTitles[modal.type])
            )}
            key={modal.type}
            onClose={closeModal}
          >
            <div
              className={
                modal.type === 'positionTpSl' ||
                modal.type === 'editMargin' ||
                modal.type === 'leverage' ||
                modal.type === 'marginMode'
                  ? ''
                  : body
              }
            >
              <LocalContent modal={modal} />
            </div>
          </PerpsDialog>
        ))}
    </>
  );
}
