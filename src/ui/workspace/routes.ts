import type { FC, SVGProps } from 'react';
import {
  RcIconAddWalletCC,
  RcIconAddressesCC,
  RcIconApprovalsCC,
  RcIconAutoLockCC,
  RcIconBridgeCC,
  RcIconChangePasswordCC,
  RcIconConnectedSitesCC,
  RcIconCurrencyCC,
  RcIconDelegationsCC,
  RcIconDustCC,
  RcIconGasTopUpCC,
  RcIconLanguageCC,
  RcIconNetworksCC,
  RcIconPreferencesCC,
  RcIconQuantumMigrationCC,
  RcIconSafe,
  RcIconSignatureCC,
  RcIconSupportCC,
  RcIconSwapCC,
  RcIconTransferSettingsCC,
  RcIconWrapCC,
} from 'ui/assets/workspace';

type SvgIcon = FC<SVGProps<SVGSVGElement>>;

export type WorkspaceNavItem = {
  path: string;
  labelKey: string;
  Icon?: SvgIcon;
};

/** Colors of the icon tiles in the More list. */
export type MoreIconTone = 'brand' | 'orange' | 'green' | 'blue' | 'neutral';

export type MoreNavItem = WorkspaceNavItem & {
  Icon: SvgIcon;
  /** Unset for a full-color icon, which is drawn without a tile. */
  tone?: MoreIconTone;
};

export type MoreNavGroup = {
  key: string;
  titleKey?: string;
  items: MoreNavItem[];
};

export const DEFAULT_PATH = '/assets';
export const MORE_PATH = '/more';

export const PRIMARY_NAV: WorkspaceNavItem[] = [
  { path: '/assets', labelKey: 'page.workspace.nav.assets' },
  { path: '/trade', labelKey: 'page.workspace.nav.trade' },
  { path: '/perps', labelKey: 'page.workspace.nav.perps' },
  { path: '/security', labelKey: 'page.workspace.nav.security' },
  { path: '/dapps', labelKey: 'page.workspace.nav.dapps' },
];

export const TRADE_TABS: WorkspaceNavItem[] = [
  {
    path: '/trade/swap',
    labelKey: 'page.workspace.trade.swap',
    Icon: RcIconSwapCC,
  },
  {
    path: '/trade/bridge',
    labelKey: 'page.workspace.trade.bridge',
    Icon: RcIconBridgeCC,
  },
  {
    path: '/trade/dust',
    labelKey: 'page.workspace.trade.dust',
    Icon: RcIconDustCC,
  },
  {
    path: '/trade/wrap',
    labelKey: 'page.workspace.trade.wrap',
    Icon: RcIconWrapCC,
  },
];

export const SECURITY_TABS: WorkspaceNavItem[] = [
  {
    path: '/security/signatures',
    labelKey: 'page.workspace.security.signatures',
    Icon: RcIconSignatureCC,
  },
  {
    path: '/security/transfer-settings',
    labelKey: 'page.workspace.security.transferSettings',
    Icon: RcIconTransferSettingsCC,
  },
  {
    path: '/security/approvals',
    labelKey: 'page.workspace.security.approvals',
    Icon: RcIconApprovalsCC,
  },
  {
    path: '/security/delegations',
    labelKey: 'page.workspace.security.delegations',
    Icon: RcIconDelegationsCC,
  },
  {
    path: '/security/quantum-migration',
    labelKey: 'page.workspace.security.quantumMigration',
    Icon: RcIconQuantumMigrationCC,
  },
];

export const MORE_GROUPS: MoreNavGroup[] = [
  {
    key: 'wallet',
    items: [
      {
        path: '/more/add-wallet',
        labelKey: 'page.workspace.more.addWallet',
        Icon: RcIconAddWalletCC,
        tone: 'brand',
      },
      {
        path: '/more/addresses',
        labelKey: 'page.workspace.more.addresses',
        Icon: RcIconAddressesCC,
        tone: 'brand',
      },
      {
        path: '/more/multisig',
        labelKey: 'page.workspace.more.multisig',
        Icon: RcIconSafe,
      },
      {
        path: '/more/gas-top-up',
        labelKey: 'page.workspace.more.gasTopUp',
        Icon: RcIconGasTopUpCC,
        tone: 'orange',
      },
    ],
  },
  {
    key: 'settings',
    titleKey: 'page.workspace.more.settings',
    items: [
      {
        path: '/more/auto-lock',
        labelKey: 'page.workspace.more.autoLock',
        Icon: RcIconAutoLockCC,
        tone: 'orange',
      },
      {
        path: '/more/change-password',
        labelKey: 'page.workspace.more.changePassword',
        Icon: RcIconChangePasswordCC,
        tone: 'orange',
      },
      {
        path: '/more/language',
        labelKey: 'page.workspace.more.language',
        Icon: RcIconLanguageCC,
        tone: 'green',
      },
      {
        path: '/more/currency',
        labelKey: 'page.workspace.more.currency',
        Icon: RcIconCurrencyCC,
        tone: 'green',
      },
      {
        path: '/more/support',
        labelKey: 'page.workspace.more.support',
        Icon: RcIconSupportCC,
        tone: 'blue',
      },
      {
        path: '/more/connected-sites',
        labelKey: 'page.workspace.more.connectedSites',
        Icon: RcIconConnectedSitesCC,
        tone: 'brand',
      },
      {
        path: '/more/networks',
        labelKey: 'page.workspace.more.networks',
        Icon: RcIconNetworksCC,
        tone: 'brand',
      },
      {
        path: '/more/preferences',
        labelKey: 'page.workspace.more.preferences',
        Icon: RcIconPreferencesCC,
        tone: 'neutral',
      },
    ],
  },
];

export const MORE_ITEMS = MORE_GROUPS.flatMap((group) => group.items);
