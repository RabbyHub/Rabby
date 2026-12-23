import { create } from 'zustand';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import type { SupportQuestion } from './questions';

type SupportState = {
  open: boolean;
  /**
   * Counts the openings of the conversation. Once opened it stays mounted, so
   * closing it keeps its draft and a message that is still being sent.
   */
  openings: number;
  /** What the user clicked to open it, until a message is sent. */
  clicked: SupportQuestion | null;
};

const CLOSED: SupportState = { open: false, openings: 0, clicked: null };

/** Kept outside React, since toasts are drawn outside the page's tree. */
export const useSupportStore = create<SupportState>(() => CLOSED);

/** The conversation exists only while the wallet is unlocked. */
export const canOpenSupport = () => {
  const {
    isInitialized,
    isBooted,
    isUnlocked,
  } = useWalletStatusStore.getState();
  return isInitialized && isBooted && isUnlocked;
};

/** Opens the conversation, with a question to offer first. */
export const openSupport = (clicked: SupportQuestion | null = null) => {
  if (!canOpenSupport()) return;
  useSupportStore.setState(({ openings }) => ({
    open: true,
    openings: openings + 1,
    clicked,
  }));
};

export const closeSupport = () =>
  useSupportStore.setState({ open: false, clicked: null });

/** A message was sent, so the question is no longer waiting to be asked. */
export const clearClicked = () => useSupportStore.setState({ clicked: null });

export const resetSupport = () => useSupportStore.setState(CLOSED);
