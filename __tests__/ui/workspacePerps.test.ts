import { wallet } from '@/ui/wallet';
import { createWorkspacePerpsWallet } from '@/ui/workspace/pages/Perps/perpsWallet';
import {
  initializeWorkspacePerpsPreferences,
  useWorkspacePerpsPreferences,
} from '@/ui/workspace/state/perpsPreferences';

jest.mock('@/ui/wallet', () => ({
  wallet: {
    getStorageSnapshot: jest.fn(),
    setStorageItem: jest.fn(),
  },
  onWalletReconnect: jest.fn(() => () => undefined),
}));

const getStorageSnapshot = wallet.getStorageSnapshot as jest.Mock;
const setStorageItem = wallet.setStorageItem as jest.Mock;

const snapshot = (state: Record<string, unknown>) => ({
  origin: 'background',
  revision: 1,
  state,
});

/** The extension's Perps getters, as the workspace reads them on seeding. */
const extensionWallet = () =>
  (({
    getPerpsSelectedCoin: jest.fn().mockResolvedValue('ETH'),
    getPerpsQuoteUnit: jest.fn().mockResolvedValue('usd'),
    getPerpsFavoritedCoins: jest.fn().mockResolvedValue(['ETH', 'SOL']),
    getPerpsMarginModePreferences: jest.fn().mockResolvedValue({}),
    getPerpsTpslModePreferences: jest.fn().mockResolvedValue(null),
    getPerpsTpslIntroShown: jest.fn().mockResolvedValue(null),
    getMarketSlippage: jest.fn().mockResolvedValue(0.02),
    getSoundEnabled: jest.fn().mockRejectedValue(new Error('offline')),
    getSkipMarketCloseConfirm: jest.fn().mockResolvedValue(true),
    getPerpsOrderConfirmations: jest.fn().mockResolvedValue(null),
    getPerpsShowPopularTradings: jest.fn().mockResolvedValue(false),
    getPerpsCandleInterval: jest.fn().mockResolvedValue('1H'),
  } as unknown) as Parameters<typeof initializeWorkspacePerpsPreferences>[0]);

describe('workspace Perps preferences', () => {
  beforeEach(() => {
    getStorageSnapshot.mockReset();
    setStorageItem.mockReset().mockResolvedValue(undefined);
  });

  it('copies the extension values once, then keeps its own', async () => {
    getStorageSnapshot.mockResolvedValue(snapshot({ seeded: false }));
    const source = extensionWallet();

    await initializeWorkspacePerpsPreferences(source);

    const state = useWorkspacePerpsPreferences.getState();
    expect(state).toMatchObject({
      seeded: true,
      selectedCoin: 'ETH',
      favoritedCoins: ['ETH', 'SOL'],
      marketSlippage: 0.02,
      // Unreadable or empty values keep the workspace defaults.
      soundEnabled: true,
      tpslModePreferences: { tp: 'pnl', sl: 'pnl' },
    });
    expect(setStorageItem).toHaveBeenCalledWith(
      'workspacePerps',
      expect.objectContaining({ seeded: true, marketSlippage: 0.02 }),
      expect.any(Array)
    );

    getStorageSnapshot.mockResolvedValue(snapshot({ ...state }));
    const again = extensionWallet();
    await initializeWorkspacePerpsPreferences(again);
    expect(again.getMarketSlippage).not.toHaveBeenCalled();
  });

  it('answers Perps preferences and account calls without the extension', async () => {
    const base = {
      setMarketSlippage: jest.fn(),
      setPerpsOrderConfirmation: jest.fn(),
      setPerpsCurrentAccount: jest.fn(),
      switchDesktopPerpsAccount: jest.fn(),
      getPerpsCurrentAccount: jest.fn(),
      getPerpsAgentWallet: jest.fn().mockResolvedValue({ vault: 'v' }),
    };
    const perpsWallet = createWorkspacePerpsWallet(
      (base as unknown) as Parameters<typeof createWorkspacePerpsWallet>[0]
    );

    await perpsWallet.setMarketSlippage(3);
    await perpsWallet.setPerpsOrderConfirmation('market', false);
    await perpsWallet.setPerpsOrderConfirmation('unknown' as never, false);
    expect(await perpsWallet.getMarketSlippage()).toBe(1);
    expect(await perpsWallet.getPerpsOrderConfirmations()).toMatchObject({
      market: false,
      limit: true,
    });
    expect(
      useWorkspacePerpsPreferences.getState().orderConfirmations
    ).not.toHaveProperty('unknown');

    const account = { address: '0x1', type: 'Watch Address', brandName: '' };
    await perpsWallet.setPerpsCurrentAccount(account);
    perpsWallet.switchDesktopPerpsAccount(account);
    expect(await perpsWallet.getPerpsCurrentAccount()).toBeNull();

    expect(base.setMarketSlippage).not.toHaveBeenCalled();
    expect(base.setPerpsOrderConfirmation).not.toHaveBeenCalled();
    expect(base.setPerpsCurrentAccount).not.toHaveBeenCalled();
    expect(base.switchDesktopPerpsAccount).not.toHaveBeenCalled();
    expect(base.getPerpsCurrentAccount).not.toHaveBeenCalled();

    // Agent wallets and everything else still come from the background.
    await expect(perpsWallet.getPerpsAgentWallet('0x1')).resolves.toEqual({
      vault: 'v',
    });
    expect(base.getPerpsAgentWallet).toHaveBeenCalledWith('0x1');
  });
});
