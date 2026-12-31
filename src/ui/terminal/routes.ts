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
} from 'ui/assets/terminal';

type SvgIcon = FC<SVGProps<SVGSVGElement>>;

/**
 * One route of the terminal. A page lives in `pages/`, in a folder that
 * follows its path (`/trade/swap` is `pages/Trade/Swap`), and is loaded on
 * demand: `component: lazy(() => import('./pages/Trade/Swap'))`. Until it is
 * built, `component` stays unset and the route shows a placeholder.
 */
export type TerminalPage = {
  path: string;
  labelKey: string;
  Icon?: SvgIcon;
  component?: ComponentType;
};

/**
 * A control the header shows right of the navigation. The header draws a
 * section's tools in this order: add wallet, Perps deposit, address switcher.
 */
export type HeaderTool = 'addWallet' | 'perpsDeposit' | 'addressSwitcher';

/** A primary section: one page, or a row of tabs with a page each. */
export type TerminalSection = TerminalPage & {
  fullWidth?: boolean;
  tabs?: {
    labelKey: string;
    pages: TerminalPage[];
  };
  /** Unset: the right of the header stays empty on this section's pages. */
  headerTools?: HeaderTool[];
};

/** Colors of the icon tiles in the More list. */
export type MoreIconTone = 'brand' | 'orange' | 'green' | 'blue' | 'neutral';

export type MorePage = TerminalPage & {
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
export const TX_REVIEW_PATH = '/assets/tx-review';
export const MORE_PATH = '/more';
export const GAS_ACCOUNT_PATH = '/more/gas-account';
export const LANGUAGE_PATH = '/more/language';
export const SIGNATURES_PATH = '/security/signatures';

/** Whether one signing request is open, in a browser tab of its own. */
export const isSigningRequest = ({
  pathname,
  search,
}: {
  pathname: string;
  search: string;
}) => {
  const params = new URLSearchParams(search);
  return (
    pathname === SIGNATURES_PATH &&
    (params.has('requestId') || params.has('handoffId'))
  );
};

const TRADE_TABS: TerminalPage[] = [
  {
    path: '/trade/swap',
    labelKey: 'page.terminal.trade.swap',
    Icon: RcIconSwapCC,
    component: lazy(() => import('./pages/Trade/Swap')),
  },
  {
    path: '/trade/bridge',
    labelKey: 'page.terminal.trade.bridge',
    Icon: RcIconBridgeCC,
  },
  {
    path: '/trade/dust',
    labelKey: 'page.terminal.trade.dust',
    Icon: RcIconDustCC,
  },
  {
    path: '/trade/wrap',
    labelKey: 'page.terminal.trade.wrap',
    Icon: RcIconWrapCC,
  },
];

const SECURITY_TABS: TerminalPage[] = [
  {
    path: SIGNATURES_PATH,
    labelKey: 'page.terminal.security.signatures',
    Icon: RcIconSignatureCC,
    component: lazy(() => import('./pages/Security/Signatures')),
  },
  {
    path: '/security/transfer-settings',
    labelKey: 'page.terminal.security.transferSettings',
    Icon: RcIconTransferSettingsCC,
  },
  {
    path: '/security/approvals',
    labelKey: 'page.terminal.security.approvals',
    Icon: RcIconApprovalsCC,
  },
  {
    path: '/security/delegations',
    labelKey: 'page.terminal.security.delegations',
    Icon: RcIconDelegationsCC,
  },
  {
    path: '/security/quantum-migration',
    labelKey: 'page.terminal.security.quantumMigration',
    Icon: RcIconQuantumMigrationCC,
  },
];

/** The header's navigation, in order. */
export const PRIMARY_NAV: TerminalSection[] = [
  {
    path: '/assets',
    labelKey: 'page.terminal.nav.assets',
    component: lazy(() => import('./pages/Assets')),
    headerTools: ['addWallet', 'addressSwitcher'],
  },
  {
    path: '/trade',
    labelKey: 'page.terminal.nav.trade',
    tabs: { labelKey: 'page.terminal.trade.label', pages: TRADE_TABS },
    headerTools: ['addressSwitcher'],
  },
  {
    path: '/perps',
    labelKey: 'page.terminal.nav.perps',
    component: lazy(() => import('./pages/Perps')),
    headerTools: ['addWallet', 'addressSwitcher'],
    fullWidth: true,
  },
  {
    path: '/security',
    labelKey: 'page.terminal.nav.security',
    tabs: { labelKey: 'page.terminal.security.label', pages: SECURITY_TABS },
  },
  {
    path: '/dapps',
    labelKey: 'page.terminal.nav.dapps',
    // An open site is `/dapps/<id>`; the page reads it from the path.
    component: lazy(() => import('./pages/Dapps')),
  },
];

/** The More page's list, reached from the header's More button. */
export const MORE_GROUPS: MorePageGroup[] = [
  {
    key: 'wallet',
    pages: [
      {
        path: '/more/add-wallet',
        labelKey: 'page.terminal.more.addWallet',
        Icon: RcIconAddWalletCC,
        tone: 'brand',
      },
      {
        path: '/more/addresses',
        labelKey: 'page.terminal.more.addresses',
        Icon: RcIconAddressesCC,
        tone: 'brand',
      },
      {
        path: '/more/multisig',
        labelKey: 'page.terminal.more.multisig',
        Icon: RcIconSafe,
      },
      {
        path: GAS_ACCOUNT_PATH,
        labelKey: 'page.terminal.more.gasAccount',
        component: lazy(() => import('./pages/More/GasAccount')),
        Icon: RcIconGasTopUpCC,
        tone: 'orange',
      },
    ],
  },
  {
    key: 'settings',
    titleKey: 'page.terminal.more.settings',
    pages: [
      {
        path: '/more/auto-lock',
        labelKey: 'page.terminal.more.autoLock',
        component: lazy(() => import('./pages/More/AutoLock')),
        Icon: RcIconAutoLockCC,
        tone: 'orange',
      },
      {
        path: '/more/change-password',
        labelKey: 'page.terminal.more.changePassword',
        Icon: RcIconChangePasswordCC,
        tone: 'orange',
      },
      {
        path: LANGUAGE_PATH,
        labelKey: 'page.terminal.more.language',
        component: lazy(() => import('./pages/More/Language')),
        Icon: RcIconLanguageCC,
        tone: 'green',
      },
      {
        path: '/more/currency',
        labelKey: 'page.terminal.more.currency',
        component: lazy(() => import('./pages/More/Currency')),
        Icon: RcIconCurrencyCC,
        tone: 'green',
      },
      {
        path: '/more/support',
        labelKey: 'page.terminal.more.support',
        Icon: RcIconSupportCC,
        tone: 'blue',
      },
      {
        path: '/more/connected-sites',
        labelKey: 'page.terminal.more.connectedSites',
        component: lazy(() => import('./pages/More/ConnectedSites')),
        Icon: RcIconConnectedSitesCC,
        tone: 'brand',
      },
      {
        path: '/more/networks',
        labelKey: 'page.terminal.more.networks',
        Icon: RcIconNetworksCC,
        tone: 'brand',
      },
      {
        path: '/more/preferences',
        labelKey: 'page.terminal.more.preferences',
        Icon: RcIconPreferencesCC,
        tone: 'neutral',
      },
    ],
  },
];

export const MORE_PAGES = MORE_GROUPS.flatMap((group) => group.pages);
