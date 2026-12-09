import { track } from '@/utils/analytics';
import { trackHomeEntryClick } from '@/ui/views/Dashboard/trackHomeEntryClick';

jest.mock('@/utils/analytics', () => ({ track: jest.fn() }));

const trackMock = track as jest.Mock;

// The extension examples in the home_entry_clicked spec.
describe('trackHomeEntryClick', () => {
  beforeEach(() => {
    trackMock.mockClear();
  });

  test('sends the section, id and name of the entry', () => {
    trackHomeEntryClick('swap_web_entry');

    expect(trackMock).toHaveBeenCalledWith('home_entry_clicked', {
      screen_id: 'home',
      entry_section: 'features_web_entry',
      entry_id: 'swap_web_entry',
      entry_name: 'Swap Web Entry',
    });
  });

  test('sends whether the balance is shown after the click', () => {
    trackHomeEntryClick('balance_visibility', {
      balance_visibility_after: 'hidden',
    });

    expect(trackMock).toHaveBeenCalledWith('home_entry_clicked', {
      screen_id: 'home',
      entry_section: 'balance_card',
      entry_id: 'balance_visibility',
      entry_name: 'Balance Visibility',
      balance_visibility_after: 'hidden',
    });
  });

  test('sends the origin of the disconnected dapp', () => {
    trackHomeEntryClick('disconnect_dapp', {
      dapp_origin: 'https://app.uniswap.org',
    });

    expect(trackMock).toHaveBeenCalledWith('home_entry_clicked', {
      screen_id: 'home',
      entry_section: 'bottom_bar',
      entry_id: 'disconnect_dapp',
      entry_name: 'Disconnect Dapp',
      dapp_origin: 'https://app.uniswap.org',
    });
  });

  // The new-user entries in the spec come as a table, with no example.
  test.each([
    ['deposit_assets_card', 'Deposit Assets Card'],
    ['wallet_backup_banner', 'Wallet Backup Banner'],
  ] as const)('sends %s as a balance card entry', (entryId, entryName) => {
    trackHomeEntryClick(entryId);

    expect(trackMock).toHaveBeenCalledWith('home_entry_clicked', {
      screen_id: 'home',
      entry_section: 'balance_card',
      entry_id: entryId,
      entry_name: entryName,
    });
  });

  // `yarn typecheck` enforces these; Jest only transpiles. Never called.
  const invalidCalls = () => {
    // @ts-expect-error this entry must send the balance state after the click
    trackHomeEntryClick('balance_visibility');
    // @ts-expect-error swap sends no extra properties
    trackHomeEntryClick('swap', { dapp_origin: 'https://app.uniswap.org' });
    // @ts-expect-error a mobile-only entry
    trackHomeEntryClick('header_feedback');
  };
});
