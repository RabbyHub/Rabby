import type { WorkspacePerpsServiceStore } from '@/background/service/workspacePerps';
import {
  DEFAULT_PERPS_ORDER_CONFIRMATIONS,
  isPerpsOrderConfirmType,
} from '@/constant/perps';
import type { PerpsOrderConfirmType } from '@/constant/perps';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import { useWorkspacePerpsPreferences } from '../../state/perpsPreferences';

const read = () => useWorkspacePerpsPreferences.getState();
const write = (partials: Partial<WorkspacePerpsServiceStore>) =>
  read().updatePreferences(partials);

/**
 * The methods the workspace answers itself instead of the background. Perps
 * preferences go to the workspace's own store; the extension's Perps account
 * is neither read nor written, and an account switch here is not broadcast to
 * Perps Pro (`switchDesktopPerpsAccount` makes every open Pro page follow).
 * Every other call, including the agent wallets and signing, reaches the
 * background unchanged.
 */
const overrides = {
  getPerpsCurrentAccount: async () => null,
  getPerpsLastUsedAccount: async () => null,
  setPerpsCurrentAccount: async () => undefined,
  switchDesktopPerpsAccount: () => undefined,
  // The floating widget on websites belongs to the extension; the workspace
  // hides its toggle and never changes it.
  setPerpsWidgetEnabled: async () => undefined,

  getPerpsSelectedCoin: async () => read().selectedCoin,
  setPerpsSelectedCoin: async (coin: string) => {
    if (coin) write({ selectedCoin: coin });
  },
  getPerpsQuoteUnit: async () => read().quoteUnit,
  setPerpsQuoteUnit: async (quoteUnit: 'base' | 'usd') => write({ quoteUnit }),
  getPerpsFavoritedCoins: async () => read().favoritedCoins,
  setPerpsFavoritedCoins: async (favoritedCoins: string[]) =>
    write({ favoritedCoins }),
  getPerpsMarginModePreferences: async () => read().marginModePreferences,
  setPerpsMarginModePreference: async (
    coin: string,
    mode: 'cross' | 'isolated'
  ) => {
    if (!coin) return;
    write({
      marginModePreferences: { ...read().marginModePreferences, [coin]: mode },
    });
  },
  getPerpsTpslModePreferences: async () => read().tpslModePreferences,
  setPerpsTpslModePreference: async (
    side: 'tp' | 'sl',
    mode: 'pnl' | 'roi'
  ) => {
    if (!['tp', 'sl'].includes(side) || !['pnl', 'roi'].includes(mode)) return;
    write({
      tpslModePreferences: { ...read().tpslModePreferences, [side]: mode },
    });
  },
  getPerpsTpslIntroShown: async () => read().tpslIntroShown,
  setPerpsTpslIntroShown: async (tab: 'partial' | 'position') => {
    if (!['partial', 'position'].includes(tab)) return;
    write({ tpslIntroShown: { ...read().tpslIntroShown, [tab]: true } });
  },
  getMarketSlippage: async () => read().marketSlippage,
  setMarketSlippage: async (slippage: number) =>
    write({ marketSlippage: Math.max(0, Math.min(1, slippage)) }),
  getSoundEnabled: async () => read().soundEnabled,
  setSoundEnabled: async (soundEnabled: boolean) => write({ soundEnabled }),
  getSkipMarketCloseConfirm: async () => read().skipMarketCloseConfirm,
  setSkipMarketCloseConfirm: async (skip: boolean) =>
    write({ skipMarketCloseConfirm: skip }),
  getPerpsOrderConfirmations: async () => ({
    ...DEFAULT_PERPS_ORDER_CONFIRMATIONS,
    ...read().orderConfirmations,
  }),
  setPerpsOrderConfirmation: async (
    type: PerpsOrderConfirmType,
    enabled: boolean
  ) => {
    if (!isPerpsOrderConfirmType(type)) return;
    write({
      orderConfirmations: { ...read().orderConfirmations, [type]: enabled },
    });
  },
  getPerpsShowPopularTradings: async () => read().showPopularTradings,
  setPerpsShowPopularTradings: async (show: boolean) =>
    write({ showPopularTradings: show }),
  getPerpsCandleInterval: async () => read().candleInterval,
  setPerpsCandleInterval: async (interval: string) => {
    if (interval) write({ candleInterval: interval });
  },
};

/** The wallet the workspace's Perps page and the Perps store call. */
export const createWorkspacePerpsWallet = <Wallet extends WalletControllerType>(
  wallet: Wallet
): Wallet =>
  new Proxy(wallet, {
    get(target, property, receiver) {
      if (Object.prototype.hasOwnProperty.call(overrides, property)) {
        return overrides[property as keyof typeof overrides];
      }
      return Reflect.get(target, property, receiver);
    },
  });
