import { act, createElement } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { message } from 'antd';
import { AskHint } from '@/ui/terminal/feedback/AskHint';
import { AskingContext } from '@/ui/terminal/feedback/AskingContext';
import { asking } from '@/ui/terminal/feedback/asking';
import {
  clearHints,
  recentQuestions,
  showHint,
  useHintLog,
} from '@/ui/terminal/feedback/hintLog';
import { installToastEntries } from '@/ui/terminal/feedback/toastEntry';
import {
  resetSupport,
  useSupportStore,
} from '@/ui/terminal/support/supportStore';
import { useWalletStatusStore } from '@/ui/state/walletStatus';

jest.mock('@/ui/state/walletStatus', () => ({
  useWalletStatusStore: jest.requireActual('zustand').create(() => ({
    isInitialized: true,
    isBooted: true,
    isUnlocked: true,
  })),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('i18next', () => ({ t: (key: string) => `text of ${key}` }));

installToastEntries();

const recent = () => recentQuestions(useHintLog.getState().hints);
/** The innermost element that shows the text. */
const find = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('body *')]
    .reverse()
    .find((element) => element.textContent === text);

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  resetSupport();
  clearHints();
  useWalletStatusStore.setState({ isUnlocked: true });
});

test('a hint is offered while it shows and for two minutes after', () => {
  jest.useFakeTimers();
  try {
    const hide = showHint('gasShort');
    showHint('rpcUnavailable');
    expect(recent()).toEqual(['rpcUnavailable', 'gasShort']);
    hide();
    showHint('gasTooLow');
    expect(recent()).toEqual(['gasTooLow', 'rpcUnavailable', 'gasShort']);
    jest.advanceTimersByTime(120_000);
    expect(recent()).toEqual(['gasTooLow', 'rpcUnavailable']);
  } finally {
    jest.useRealTimers();
  }
});

test('errors lead to the conversation, successes and loading do not', async () => {
  const show = (toast: () => void) =>
    act(async () => {
      toast();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  const { clicked, open } = useSupportStore.getState();
  expect([clicked, open]).toEqual([null, false]);

  await show(() => {
    message.success('done');
    message.loading('wait');
  });
  act(() => find('done')!.click());
  act(() => find('wait')!.click());
  expect(useSupportStore.getState().open).toBe(false);
  expect(recent()).toEqual([]);

  // Known by its text, also where shared code shows it.
  await show(() => message.error('text of page.gasAccount.loginFailed'));
  expect(recent()).toEqual(['gasLoginFailed']);
  act(() => find('text of page.gasAccount.loginFailed')!.click());
  expect(useSupportStore.getState()).toMatchObject({
    open: true,
    clicked: 'gasLoginFailed',
  });

  // Named by the caller, where the text says nothing.
  await show(() => message.error(asking('gasWithdrawFailed', 'Failed')));
  act(() => find('Failed')!.click());
  expect(useSupportStore.getState().clicked).toBe('gasWithdrawFailed');

  // While the wallet is locked there is no conversation to lead to.
  resetSupport();
  useWalletStatusStore.setState({ isUnlocked: false });
  await show(() => message.error('locked'));
  act(() => find('locked')!.click());
  expect(useSupportStore.getState().open).toBe(false);
});

test('a dialog that decides something records the hint but shows no way out', () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const hint = createElement(AskHint, { question: 'simulationFailed' });
  const render = (element: ReactElement) => act(() => root.render(element));

  render(createElement(AskingContext.Provider, { value: false }, hint));
  expect(container.querySelector('button')).toBeNull();
  expect(recent()).toEqual(['simulationFailed']);

  render(createElement(AskingContext.Provider, { value: true }, hint));
  act(() => container.querySelector('button')!.click());
  expect(useSupportStore.getState().clicked).toBe('simulationFailed');
  act(() => root.unmount());
});
