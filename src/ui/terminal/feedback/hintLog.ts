import { create } from 'zustand';
import type { SupportQuestion } from '../support/questions';

// What the terminal's pages told the user lately: errors and notices that
// were on the screen. Only the question each raises is kept, in this tab's
// memory; never its text.

const MAX_HINTS = 32;
/** How long a hint is still worth asking about once it is gone. */
const KEPT_MS = 120_000;

type Hint = { id: number; question: SupportQuestion; visible: boolean };

/** The newest first. */
export const useHintLog = create<{ hints: Hint[] }>(() => ({ hints: [] }));

let nextId = 0;

/** Notes a hint that came on the screen. Call what it returns once it goes. */
export const showHint = (question: SupportQuestion) => {
  const id = nextId++;
  useHintLog.setState(({ hints }) => ({
    hints: [{ id, question, visible: true }, ...hints].slice(0, MAX_HINTS),
  }));
  return () => {
    useHintLog.setState(({ hints }) => ({
      hints: hints.map((hint) =>
        hint.id === id ? { ...hint, visible: false } : hint
      ),
    }));
    setTimeout(() => {
      useHintLog.setState(({ hints }) => ({
        hints: hints.filter((hint) => hint.id !== id),
      }));
    }, KEPT_MS);
  };
};

/** What is on the screen now, then what just went, without repeats. */
export const recentQuestions = (hints: Hint[]) => [
  ...new Set(
    [
      ...hints.filter(({ visible }) => visible),
      ...hints.filter(({ visible }) => !visible),
    ].map(({ question }) => question)
  ),
];

/** For another account: what is still on the screen stays. */
export const forgetPastHints = () =>
  useHintLog.setState(({ hints }) => ({
    hints: hints.filter(({ visible }) => visible),
  }));

export const clearHints = () => useHintLog.setState({ hints: [] });
