import { getChangelog } from 'changeLogs/index';
import { create } from 'zustand';

import { wallet } from '@/ui/wallet';

export type AppVersionState = {
  firstNotice: boolean;
  updateContent: string;
  version: string;
};

type AppVersionActions = {
  checkIfFirstLoginAsync: (locale?: string) => Promise<void>;
  afterFirstLogin: () => void;
};

export type AppVersionStore = AppVersionState & AppVersionActions;

const initialState: AppVersionState = {
  firstNotice: false,
  updateContent: '',
  version: '',
};

export const useAppVersionStore = create<AppVersionStore>()((set) => ({
  ...initialState,

  async checkIfFirstLoginAsync(locale = 'en') {
    if (!(await wallet.getIsFirstOpen())) {
      set({ firstNotice: false });
      return;
    }

    const version = process.env.release || '0';
    const updateContent = getChangelog(version, locale);
    set({ version, updateContent, firstNotice: !!updateContent });
  },

  afterFirstLogin() {
    void wallet.updateIsFirstOpen();
    set({ firstNotice: false });
  },
}));
