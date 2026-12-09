import type { Chain } from '@/types/chain';
import { create } from 'zustand';

export type NewUserGuideState = {
  password?: string;
  seedPhrase?: string;
  privateKey?: string;
  gnosis?: {
    address: string;
    chainList: Chain[];
  };
  passphrase?: string;
  clearKeyringId?: number;
};

type NewUserGuideActions = {
  setStore: (partials: Partial<NewUserGuideState>) => void;
  setSeedPhrase: (
    seedPhrase: string,
    passphrase: string,
    generation: number
  ) => boolean;
  clearSeedPhrase: () => void;
  clearStore: () => void;
};

export type NewUserGuideStore = {
  data: NewUserGuideState;
  seedPhraseGeneration: number;
} & NewUserGuideActions;

const createInitialState = (): NewUserGuideState => ({
  password: '',
  seedPhrase: '',
  privateKey: '',
  gnosis: undefined,
  passphrase: '',
});

const createClearedState = (): NewUserGuideState => ({
  password: undefined,
  seedPhrase: undefined,
  privateKey: undefined,
  gnosis: undefined,
  passphrase: undefined,
  clearKeyringId: undefined,
});

export const useNewUserGuideStore = create<NewUserGuideStore>()((set, get) => ({
  data: createInitialState(),
  seedPhraseGeneration: 0,

  setStore(partials) {
    set((state) => ({
      data: {
        ...state.data,
        ...partials,
      },
    }));
  },
  setSeedPhrase(seedPhrase, passphrase, generation) {
    // An async create or import started before a lock must not refill the cache.
    const state = get();
    if (state.seedPhraseGeneration !== generation) return false;
    state.setStore({ seedPhrase, passphrase });
    return true;
  },
  clearSeedPhrase() {
    set((state) => ({
      data: { ...state.data, seedPhrase: undefined, passphrase: undefined },
      seedPhraseGeneration: state.seedPhraseGeneration + 1,
    }));
  },
  clearStore() {
    set((state) => ({
      data: createClearedState(),
      seedPhraseGeneration: state.seedPhraseGeneration + 1,
    }));
  },
}));
