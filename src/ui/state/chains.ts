import { wallet } from '@/ui/wallet';
import { ChainLists, getChainLists, updateChainStore } from '@/utils/chain';
import { createExtensionStoreOptions } from './createStore/createExtensionStoreOptions';
import { createRabbyStore } from './createStore/createRabbyStore';
import { useSwapStore } from './swap';

export type ChainsState = ChainLists;

/** This window's read-only copy of the background's chain lists. */
export const useChainsStore = createRabbyStore<ChainsState>(
  getChainLists,
  createExtensionStoreOptions<ChainsState, 'chains'>({
    storageKey: 'chains',
    autoHydrate: false,
    onError(error) {
      console.error('[chainsStore]', error);
    },
  })
);

// First subscriber, so `findChain` is up to date before any component renders.
useChainsStore.subscribe((lists) => updateChainStore(lists));

export const initializeChainsStore = async () => {
  void wallet.getCustomTestnetLogos();
  await Promise.all([
    useChainsStore.persist.hydrate(),
    useSwapStore.persist.hydrate(),
  ]);
  useSwapStore.getState().checkStore();
};
