import { lazy } from 'react';
import type { ComponentType, FC, SVGProps } from 'react';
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

/**
 * One route of the workspace. A page lives in `pages/`, in a folder that
 * follows its path (`/trade/swap` is `pages/Trade/Swap`), and is loaded on
 * demand: `component: lazy(() => import('./pages/Trade/Swap'))`. Until it is
 * built, `component` stays unset and the route shows a placeholder.
 */
export type WorkspacePage = {
  path: string;
  labelKey: string;
  Icon?: SvgIcon;
  component?: ComponentType;
};

/** A primary section: one page, or a row of tabs with a page each. */
export type WorkspaceSection = WorkspacePage & {
  tabs?: {
    labelKey: string;
    pages: WorkspacePage[];
  };
  /**
   * The page fills the whole area under the header, edge to edge, and lays
   * itself out (e.g. a trading screen), instead of sitting in the content
   * column.
   */
  fullBleed?: boolean;
};

/** Colors of the icon tiles in the More list. */
export type MoreIconTone = 'brand' | 'orange' | 'green' | 'blue' | 'neutral';

export type MorePage = WorkspacePage & {
  Icon: SvgIcon;
  /** Unset for a full-color icon, which is drawn without a tile. */
  tone?: MoreIconTone;
};

export type MorePageGroup = {
  key: string;
  titleKey?: string;
  pages: MorePage[];
};

export const DEFAULT_PATH = '/assets';
export const MORE_PATH = '/more';

const TRADE_TABS: WorkspacePage[] = [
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

const SECURITY_TABS: WorkspacePage[] = [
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

/** The header's navigation, in order. */
export const PRIMARY_NAV: WorkspaceSection[] = [
  { path: '/assets', labelKey: 'page.workspace.nav.assets' },
  {
    path: '/trade',
    labelKey: 'page.workspace.nav.trade',
    tabs: { labelKey: 'page.workspace.trade.label', pages: TRADE_TABS },
  },
  {
    path: '/perps',
    labelKey: 'page.workspace.nav.perps',
    component: lazy(() => import('./pages/Perps')),
    fullBleed: true,
  },
  {
    path: '/security',
    labelKey: 'page.workspace.nav.security',
    tabs: { labelKey: 'page.workspace.security.label', pages: SECURITY_TABS },
  },
  { path: '/dapps', labelKey: 'page.workspace.nav.dapps' },
];

/** The More page's list, reached from the header's More button. */
export const MORE_GROUPS: MorePageGroup[] = [
  {
    key: 'wallet',
    pages: [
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
    pages: [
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

export const MORE_PAGES = MORE_GROUPS.flatMap((group) => group.pages);
