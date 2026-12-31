import { create } from 'zustand';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import type { SupportQuestion } from './questions';
import { entryTarget, getSupportSessions } from './supportSessions';

type SupportState = {
  open: boolean;
  /**
   * Counts the openings of the conversation. Once opened it stays mounted, so
   * closing it keeps its draft and a message that is still being sent.
   */
  openings: number;
  /** What the user clicked to open it, until a message is sent. */
  clicked: SupportQuestion | null;
  /**
   * The session shown (see ./supportSessions). Null for a new one, which
   * begins with its first message.
   */
  sessionId: string | null;
  /**
   * The user is asked whether to go on with the session shown or to start a
   * new one. Nothing is written in it until then.
   */
  choosing: boolean;
  /**
   * Counts the turns from one session to another. What is typed, chosen and
   * asked belongs to a session, and starts over with the next.
   */
  turns: number;
};

const CLOSED: SupportState = {
  open: false,
  openings: 0,
  clicked: null,
  sessionId: null,
  choosing: false,
  turns: 0,
};

/** Shows a session. Showing the one already shown is no turn. */
const turnTo = (
  { sessionId: shown, turns }: SupportState,
  sessionId: string | null
) => ({
  sessionId,
  choosing: false,
  turns: sessionId === shown ? turns : turns + 1,
});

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

/**
 * Opens the conversation from an error, a notice or a question mark on a
 * page: on a new session, with the question it raises to offer first. What
 * the page said is another matter than the session before, which stays as
 * it was.
 */
export const openSupport = (clicked: SupportQuestion) => {
  if (!canOpenSupport()) return;
  useSupportStore.setState((state) => ({
    open: true,
    openings: state.openings + 1,
    clicked,
    ...turnTo(state, null),
  }));
};

/**
 * Opens the conversation from its quick entry: on the session there is
 * something to read in, on the one the team is in, on a new one, or on the
 * last with the choice to go on or start anew (see `entryTarget`).
 */
export const openSupportEntry = () => {
  if (!canOpenSupport()) return;
  const { sessionId, choosing } = entryTarget(getSupportSessions());
  useSupportStore.setState((state) => ({
    open: true,
    openings: state.openings + 1,
    clicked: null,
    ...turnTo(state, sessionId),
    choosing,
  }));
};

export const closeSupport = () =>
  useSupportStore.setState({ open: false, clicked: null });

/** The user goes on with the session shown. */
export const continueSupportSession = () =>
  useSupportStore.setState({ choosing: false });

/** A new session. The one before stays as it was. */
export const startSupportSession = () =>
  useSupportStore.setState((state) => ({
    clicked: null,
    ...turnTo(state, null),
  }));

/** One of the sessions, picked from their list. */
export const showSupportSession = (sessionId: string) =>
  useSupportStore.setState((state) => turnTo(state, sessionId));

/**
 * The new session began with its first message: it is the same one still,
 * now with a name.
 */
export const adoptSupportSession = (sessionId: string) =>
  useSupportStore.setState((state) =>
    state.sessionId === null ? { sessionId } : state
  );

/** A message was sent, so the question is no longer waiting to be asked. */
export const clearClicked = () => useSupportStore.setState({ clicked: null });

export const resetSupport = () => useSupportStore.setState(CLOSED);
