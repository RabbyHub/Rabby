import { ChainLists, updateChainStore } from '@/utils/chain';
import { broadcastStoreChange } from './persistStore';

export const setChainLists = (lists: Partial<ChainLists>) => {
  updateChainStore(lists);
  broadcastStoreChange('chains', lists);
};
