import { track } from '@/utils/analytics';

// The home page entries that report home_entry_clicked, from the event spec.
// The key is the entry_id: never change it, or data from before and after a
// rename can no longer be joined. The name follows the label on screen.
const HOME_ENTRIES = {
  wallet_selector: { section: 'header', name: 'Wallet Selector' },
  header_address_copy: { section: 'header', name: 'Address Copy' },
  header_gas_account: { section: 'header', name: 'Gas Account' },
  header_settings: { section: 'header', name: 'Settings' },

  balance_visibility: { section: 'balance_card', name: 'Balance Visibility' },
  balance_refresh: { section: 'balance_card', name: 'Balance Refresh' },
  balance_web_entry: { section: 'balance_card', name: 'Balance Web Entry' },
  portfolio_expand: { section: 'balance_card', name: 'Portfolio Expand' },
  deposit_assets_card: {
    section: 'balance_card',
    name: 'Deposit Assets Card',
  },
  wallet_backup_banner: {
    section: 'balance_card',
    name: 'Wallet Backup Banner',
  },

  swap: { section: 'features', name: 'Swap' },
  bridge: { section: 'features', name: 'Bridge' },
  send: { section: 'features', name: 'Send' },
  receive: { section: 'features', name: 'Receive' },
  perps: { section: 'features', name: 'Perps' },
  transactions: { section: 'features', name: 'Transactions' },
  approvals: { section: 'features', name: 'Approvals' },
  staking: { section: 'features', name: 'Staking' },
  mobile_sync: { section: 'features', name: 'Mobile Sync' },
  dapps: { section: 'features', name: 'Dapps' },
  convert_dust: { section: 'features', name: 'Convert Dust' },
  rabby_points: { section: 'features', name: 'Rabby Points' },

  swap_web_entry: { section: 'features_web_entry', name: 'Swap Web Entry' },
  send_web_entry: { section: 'features_web_entry', name: 'Send Web Entry' },
  bridge_web_entry: {
    section: 'features_web_entry',
    name: 'Bridge Web Entry',
  },
  transactions_web_entry: {
    section: 'features_web_entry',
    name: 'Transactions Web Entry',
  },
  approvals_web_entry: {
    section: 'features_web_entry',
    name: 'Approvals Web Entry',
  },
  perps_web_entry: { section: 'features_web_entry', name: 'Perps Web Entry' },

  disconnect_dapp: { section: 'bottom_bar', name: 'Disconnect Dapp' },
  select_chain: { section: 'bottom_bar', name: 'Select Chain' },
} as const;

export type HomeEntryId = keyof typeof HOME_ENTRIES;

// Properties that only these entries send, and must send.
type EntryProps = {
  balance_visibility: { balance_visibility_after: 'visible' | 'hidden' };
  // An origin only (scheme, host and port), never a path or query.
  disconnect_dapp: { dapp_origin: string };
};

// Call it from the click handler, before the handler navigates or closes the
// popup, and only for a click that does something.
export const trackHomeEntryClick = <Id extends HomeEntryId>(
  entryId: Id,
  ...[props]: Id extends keyof EntryProps ? [EntryProps[Id]] : []
) => {
  const { section, name } = HOME_ENTRIES[entryId];
  track('home_entry_clicked', {
    screen_id: 'home',
    entry_section: section,
    entry_id: entryId,
    entry_name: name,
    ...props,
  });
};
