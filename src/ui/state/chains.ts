import type { Chain } from '@/types/chain';
import { create } from 'zustand';

import type { TestnetChain } from '@/background/service/customTestnet';
import { useSwapStore } from '@/ui/state/swap';
import { wallet } from '@/ui/wallet';
import {
  getChainList,
  getMainnetListFromLocal,
  updateChainStore,
} from '@/utils/chain';

export type ChainsState = {
  mainnetList: Chain[];
  testnetList: TestnetChain[];
};

export type ChainsActions = {
  setField: (payload: Partial<ChainsState>) => void;
  init: () => Promise<void>;
};

export type ChainsStore = ChainsState & ChainsActions;

export const getDefaultChainsState = (): ChainsState => ({
  mainnetList: getChainList('mainnet'),
  testnetList: getChainList('testnet') as TestnetChain[],
});

export const useChainsStore = create<ChainsStore>()((set) => ({
  ...getDefaultChainsState(),

  setField(payload) {
    set(payload);
  },
  async init() {
    void wallet.getCustomTestnetLogos();
    await Promise.all([
      wallet.getCustomTestnetList().then((testnetList) => {
        updateChainStore({ testnetList });
        set({ testnetList });
      }),
      getMainnetListFromLocal().then((mainnetList) => {
        if (mainnetList.length) {
          updateChainStore({ mainnetList });
          set({ mainnetList });
        }
      }),
    ]);
    useSwapStore.getState().checkStore();
  },
}));

export const initializeChainsStore = () => useChainsStore.getState().init();
