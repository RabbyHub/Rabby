import React from 'react';
import { usePerpsActions } from '@/ui/views/Perps/hooks/usePerpsActions';
import { usePerpsPopupNav } from '../hooks/usePerpsPopupNav';
import { EnableUnifiedAccountModal } from '../modal/EnableUnifiedAccountModal';
import { SpotSwapModal } from '../modal/SpotSwapModal';
import { TransferToPerpsModal } from '../modal/TransferToPerpsModal';
import { DepositWithdrawModal } from './DepositWithdrawModal';

/**
 * The account action windows (deposit, withdraw, stablecoin swap, unified
 * account, transfer to Perps), opened through the `actions` URL parameter by
 * usePerpsPopupNav. Shared by Perps Pro and the workspace's Perps page.
 */
export const PerpsActionModals: React.FC = () => {
  const {
    action,
    source,
    target,
    disableSwitch,
    next,
    isActionOpen,
    getActionZIndex,
    closePerpsPopup,
    advancePerpsPopup,
    openPerpsPopup,
  } = usePerpsPopupNav();
  const { handleEnableUnifiedAccount } = usePerpsActions();

  return (
    <>
      <DepositWithdrawModal
        visible={isActionOpen('deposit') || isActionOpen('withdraw')}
        type={action === 'withdraw' ? 'withdraw' : 'deposit'}
        zIndex={getActionZIndex('deposit') ?? getActionZIndex('withdraw')}
        onCancel={closePerpsPopup}
      />

      <SpotSwapModal
        visible={isActionOpen('swap')}
        zIndex={getActionZIndex('swap')}
        sourceAsset={source}
        targetAsset={target}
        disableSwitch={disableSwitch}
        onDeposit={() => {
          openPerpsPopup('deposit');
        }}
        onClose={closePerpsPopup}
      />

      <EnableUnifiedAccountModal
        visible={isActionOpen('enable-unified')}
        zIndex={getActionZIndex('enable-unified')}
        onCancel={closePerpsPopup}
        onConfirm={async () => {
          const ok = await handleEnableUnifiedAccount();
          if (ok && next) {
            // We took over the close path by advancing to the chained popup.
            // Return false so the modal skips its own onCancel call, which
            // would otherwise wipe the freshly pushed URL params.
            advancePerpsPopup();
            return false;
          }
          return ok;
        }}
      />

      <TransferToPerpsModal
        visible={isActionOpen('transfer-to-perps')}
        zIndex={getActionZIndex('transfer-to-perps')}
        onClose={closePerpsPopup}
      />
    </>
  );
};
