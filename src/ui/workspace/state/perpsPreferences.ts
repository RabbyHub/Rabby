import type { WorkspacePerpsServiceStore } from '@/background/service/workspacePerps';
import { DEFAULT_PERPS_ORDER_CONFIRMATIONS } from '@/constant/perps';
import { createExtensionStoreOptions } from '@/ui/state/createStore/createExtensionStoreOptions';
import { createRabbyStore } from '@/ui/state/createStore/createRabbyStore';
import type { WalletControllerType } from '@/ui/utils/WalletContext';

type WorkspacePerpsPreferencesState = WorkspacePerpsServiceStore & {
  updatePreferences: (partials: Partial<WorkspacePerpsServiceStore>) => void;
};

/**
 * The workspace's own Perps preferences, kept by the background
 * `workspacePerps` store. The popup's Perps and Perps Pro never read them, and
 * the workspace never writes theirs.
 */
export const useWorkspacePerpsPreferences = createRabbyStore<WorkspacePerpsPreferencesState>(
  (set) => ({
    seeded: false,
    selectedCoin: 'BTC',
    quoteUnit: 'base',
    favoritedCoins: [],
    marginModePreferences: {},
    tpslModePreferences: { tp: 'pnl', sl: 'pnl' },
    tpslIntroShown: { partial: false, position: false },
    marketSlippage: 0.05,
    soundEnabled: true,
    skipMarketCloseConfirm: false,
    orderConfirmations: { ...DEFAULT_PERPS_ORDER_CONFIRMATIONS },
    showPopularTradings: true,
    candleInterval: '15M',
    updatePreferences(partials) {
      set(partials);
    },
  }),
  createExtensionStoreOptions<WorkspacePerpsPreferencesState, 'workspacePerps'>(
    {
      storageKey: 'workspacePerps',
      // The Perps page hydrates (and seeds) before it reads any preference.
      autoHydrate: false,
      onError(error) {
        console.error('[workspacePerpsPreferences]', error);
      },
    }
  )
);

type ExtensionPerpsPreferences = Omit<WorkspacePerpsServiceStore, 'seeded'>;

/**
 * The extension's current Perps preferences, read once as the workspace's
 * starting point. A value that cannot be read keeps the workspace default.
 */
const readExtensionPerpsPreferences = async (
  wallet: WalletControllerType
): Promise<Partial<ExtensionPerpsPreferences>> => {
  const reads: {
    [Key in keyof ExtensionPerpsPreferences]: () => Promise<
      ExtensionPerpsPreferences[Key]
    >;
  } = {
    selectedCoin: () => wallet.getPerpsSelectedCoin(),
    quoteUnit: () => wallet.getPerpsQuoteUnit(),
    favoritedCoins: () => wallet.getPerpsFavoritedCoins(),
    marginModePreferences: () => wallet.getPerpsMarginModePreferences(),
    tpslModePreferences: () => wallet.getPerpsTpslModePreferences(),
    tpslIntroShown: () => wallet.getPerpsTpslIntroShown(),
    marketSlippage: () => wallet.getMarketSlippage(),
    soundEnabled: () => wallet.getSoundEnabled(),
    skipMarketCloseConfirm: () => wallet.getSkipMarketCloseConfirm(),
    orderConfirmations: () => wallet.getPerpsOrderConfirmations(),
    showPopularTradings: () => wallet.getPerpsShowPopularTradings(),
    candleInterval: () => wallet.getPerpsCandleInterval(),
  };
  const keys = Object.keys(reads) as (keyof ExtensionPerpsPreferences)[];
  const results = await Promise.allSettled(keys.map((key) => reads[key]()));
  return keys.reduce<Partial<ExtensionPerpsPreferences>>(
    (values, key, index) => {
      const result = results[index];
      if (result.status === 'fulfilled' && result.value != null) {
        (values as Record<string, unknown>)[key] = result.value;
      }
      return values;
    },
    {}
  );
};

/**
 * Loads the workspace's Perps preferences. The first time, it copies the
 * extension's values (read only) so a user's slippage, favourites and so on
 * carry over; after that the two copies are independent.
 */
export const initializeWorkspacePerpsPreferences = async (
  wallet: WalletControllerType
) => {
  const store = useWorkspacePerpsPreferences;
  await store.persist.hydrate();
  if (store.getState().seeded) return;
  const values = await readExtensionPerpsPreferences(wallet);
  store.getState().updatePreferences({ ...values, seeded: true });
  try {
    await store.persist.flush();
  } catch (error) {
    // The background rejected the copy and the store went back to its own
    // snapshot; the defaults stay in use and the copy is retried next time.
    console.error('[workspacePerpsPreferences] seeding failed', error);
  }
};
