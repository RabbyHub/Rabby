import { ChainLists, updateChainStore } from '@/utils/chain';
import { broadcastStoreChange } from './persistStore';

/**
 * The only way to change the chain lists: the background's own helpers
 * (`findChain`, ...) and `useChainsStore` in every UI window get the change.
 */
export const setChainLists = (lists: Partial<ChainLists>) => {
  updateChainStore(lists);
  broadcastStoreChange('chains', lists);
};
