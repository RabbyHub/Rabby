import React from 'react';
import { ReactComponent as RcLogoSafe } from 'ui/assets/walletlogo/safe.svg';

// These icons are drawn at the size in their files: svgo drops a viewBox that
// matches width and height, and an svg without one is clipped, not scaled.

/** safe.svg is 100px wide; its viewBox is put back so it scales to its box. */
export const RcIconSafe = (props: React.SVGProps<SVGSVGElement>) => (
  <RcLogoSafe viewBox="0 0 100 100" {...props} />
);

export { ReactComponent as RcIconPinCC } from './pin-cc.svg';
export { ReactComponent as RcIconPinFillCC } from './pin-fill-cc.svg';

// The Websites page. These keep a viewBox that differs from their size (or
// are sized in em), so they scale with their box.
export { ReactComponent as RcIconSearchCC } from './search-cc.svg';
export { ReactComponent as RcIconSidebarCollapseCC } from './sidebar-collapse-cc.svg';
export { ReactComponent as RcIconGuardCC } from './guard-cc.svg';
export { ReactComponent as RcIconSignatureHistoryCC } from './signature-history-cc.svg';
export { ReactComponent as RcIconCloseCC } from './close-cc.svg';
export { ReactComponent as RcIconExternalCC } from './external-cc.svg';
export { ReactComponent as RcIconChevronRightCC } from './chevron-right-cc.svg';
export { ReactComponent as RcIconCheckCC } from './check-cc.svg';
export { ReactComponent as RcIconChatCC } from './chat-cc.svg';
export { ReactComponent as RcIconSendCC } from './send-cc.svg';
export { ReactComponent as RcIconSoundOnCC } from './sound-on-cc.svg';
export { ReactComponent as RcIconSoundOffCC } from './sound-off-cc.svg';
export { ReactComponent as RcIconHistoryCC } from './history-cc.svg';

export { ReactComponent as RcIconSwapCC } from './swap-cc.svg';
export { ReactComponent as RcIconBridgeCC } from './bridge-cc.svg';
export { ReactComponent as RcIconDustCC } from './dust-cc.svg';
export { ReactComponent as RcIconWrapCC } from './wrap-cc.svg';

export { ReactComponent as RcIconSignatureCC } from './signature-cc.svg';
export { ReactComponent as RcIconTransferSettingsCC } from './transfer-settings-cc.svg';
export { ReactComponent as RcIconApprovalsCC } from './approvals-cc.svg';
export { ReactComponent as RcIconDelegationsCC } from './delegations-cc.svg';
export { ReactComponent as RcIconQuantumMigrationCC } from './quantum-migration-cc.svg';

export { ReactComponent as RcIconAddWalletCC } from './add-wallet-cc.svg';
export { ReactComponent as RcIconAddressesCC } from './addresses-cc.svg';
export { ReactComponent as RcIconGasTopUpCC } from './gas-top-up-cc.svg';
export { ReactComponent as RcIconAutoLockCC } from './auto-lock-cc.svg';
export { ReactComponent as RcIconChangePasswordCC } from './change-password-cc.svg';
export { ReactComponent as RcIconLanguageCC } from './language-cc.svg';
export { ReactComponent as RcIconCurrencyCC } from './currency-cc.svg';
export { ReactComponent as RcIconSupportCC } from './support-cc.svg';
export { ReactComponent as RcIconConnectedSitesCC } from './connected-sites-cc.svg';
export { ReactComponent as RcIconNetworksCC } from './networks-cc.svg';
export { ReactComponent as RcIconPreferencesCC } from './preferences-cc.svg';
