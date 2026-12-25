import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import type { Location } from 'react-router';
import { message } from 'antd';
import { clearCache } from 'ahooks';

import { createQueryClient } from '@/ui/query';
import { WalletProvider } from '@/ui/utils/WalletContext';
import { useAccountStore } from '@/ui/state/account';

import { ACCOUNT, resetEnv, wallet } from './env';
import { stubAssetImports } from './moduleStubs';

// Fake timers own setTimeout and Date: debounces and polls only move when a
// test advances them, and `freezeClockAt` pins Date.now so a tx deadline built
// from it is exact.
export const START_TIME = Date.UTC(2026, 11, 1, 0, 0, 0);
export const SUBMIT_TIME = Date.UTC(2026, 11, 1, 8, 0, 0);

const PAGE_ENTRIES = [
  'ui/views/Staking/Detail.tsx',
  'ui/views/Staking/index.tsx',
];

export const loadPages = () => {
  stubAssetImports(PAGE_ENTRIES);
  // Required, not imported: the asset stubs must be registered first.
  /* eslint-disable @typescript-eslint/no-var-requires */
  return {
    Detail: require('@/ui/views/Staking/Detail').default as React.ComponentType,
    List: require('@/ui/views/Staking/index').default as React.ComponentType,
  };
  /* eslint-enable @typescript-eslint/no-var-requires */
};

// The repo's @types/jest is v27; the Jest 29 runtime has these timer APIs.
const timers = jest as typeof jest & {
  useFakeTimers(config: { now: number }): typeof jest;
  advanceTimersByTimeAsync(ms: number): Promise<void>;
};

const reactActEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let mounted: Array<{ root: Root; container: HTMLElement }> = [];
let consoleSpies: jest.SpyInstance[] = [];

// recharts measures its box with getComputedStyle. jsdom's selector engine
// throws there when an antd `:has(...)` rule meets a Tailwind class such as
// `h-[106px]`; the element's inline style stands in.
const { getComputedStyle } = window;
const safeComputedStyle: typeof getComputedStyle = (element, pseudo) => {
  try {
    return getComputedStyle.call(window, element, pseudo);
  } catch {
    return (element as HTMLElement).style;
  }
};

export const setupPageTest = () => {
  beforeEach(() => {
    reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    timers.useFakeTimers({ now: START_TIME });
    (globalThis as any).ResizeObserver = NoopObserver;
    // jsdom has no layout; the detail page's sticky bar border never shows.
    (globalThis as any).IntersectionObserver = NoopObserver;
    window.getComputedStyle = safeComputedStyle;
    // jsdom has no matchMedia; the theme and antd's responsive hooks read it.
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as any;
    resetEnv();
    useAccountStore.setState({ currentAccount: ACCOUNT as any });
    // Shell stores and antd log noise unrelated to the staking page.
    consoleSpies = [
      jest.spyOn(console, 'error').mockImplementation(() => undefined),
      jest.spyOn(console, 'warn').mockImplementation(() => undefined),
    ];
  });

  afterEach(async () => {
    // antd's global message holder renders on timers; let the destroy run
    // under this test's fake clock so the next test starts with no toasts.
    message.destroy();
    await settle(1000);
    mounted.forEach(({ root }) => act(() => root.unmount()));
    mounted.forEach(({ container }) => container.remove());
    mounted = [];
    // ahooks keeps request caches in module state; drop them between tests.
    clearCache();
    jest.useRealTimers();
    consoleSpies.forEach((spy) => spy.mockRestore());
    delete reactActEnvironment.IS_REACT_ACT_ENVIRONMENT;
  });
};

export const mountPage = (Page: React.ComponentType, url: string) => {
  // The current URL, read the way the tests read a history object.
  const history = { location: (undefined as unknown) as Location };
  const LocationProbe = () => {
    history.location = useLocation();
    return null;
  };
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const entry = { root, container };
  mounted.push(entry);
  const unmount = () => {
    act(() => root.unmount());
    container.remove();
    mounted = mounted.filter((item) => item !== entry);
  };
  act(() => {
    root.render(
      React.createElement(
        QueryClientProvider,
        { client: createQueryClient() },
        React.createElement(
          WalletProvider,
          { wallet },
          React.createElement(
            MemoryRouter,
            { initialEntries: [url] },
            React.createElement(Page),
            React.createElement(LocationProbe)
          )
        )
      )
    );
  });
  return { history, container, unmount };
};

/** Lets pending promises and timers run for `ms` of fake time. */
export const settle = async (ms = 50) => {
  await act(async () => {
    await timers.advanceTimersByTimeAsync(ms);
  });
};

export const waitFor = async <T>(
  read: () => T | undefined | null | false,
  { timeout = 5000, step = 20, what = 'condition' } = {}
): Promise<T> => {
  let elapsed = 0;
  for (;;) {
    const value = read();
    if (value) {
      return value as T;
    }
    if (elapsed >= timeout) {
      throw new Error(
        `Timed out waiting for ${what}. Body text: ${document.body.textContent?.slice(
          0,
          2000
        )}`
      );
    }
    await settle(step);
    elapsed += step;
  }
};

/** Pins Date.now (and so tx deadlines) to `time` until timers advance. */
export const freezeClockAt = (time = SUBMIT_TIME) => {
  jest.setSystemTime(time);
};

// --- DOM queries. Everything is matched by visible text so the tests do not
// depend on component structure or class names; antd portals render into
// document.body, so queries search the whole body.

const normalize = (text: string | null | undefined) =>
  (text || '').replace(/\s+/g, ' ').trim();

export const textOf = (element: Element | null | undefined) =>
  normalize(element?.textContent);

export const allButtons = (text: string) =>
  Array.from(document.body.querySelectorAll('button')).filter(
    (button) => textOf(button) === text
  );

export const click = (element: Element) => {
  act(() => {
    (element as HTMLElement).click();
  });
};

export const typeInto = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

/** The open action sheet (the last dialog), or undefined. */
export const openSheet = () => {
  const dialogs = Array.from(document.body.querySelectorAll('[role="dialog"]'));
  return dialogs[dialogs.length - 1] as HTMLElement | undefined;
};

/** Text inputs of the open action sheet, in DOM order. */
export const sheetInputs = () =>
  Array.from(openSheet()?.querySelectorAll('input') || []).filter(
    (input) => input.type !== 'checkbox' && input.type !== 'hidden'
  );

/** Clicks the enabled button labelled `text` inside the open action sheet. */
export const clickSheetButton = async (text: string) => {
  const button = await waitFor(
    () =>
      Array.from(openSheet()?.querySelectorAll('button') || []).find(
        (item) => textOf(item) === text && !item.disabled
      ),
    { what: `enabled sheet button "${text}"` }
  );
  click(button);
  return button;
};

export const bodyText = () => textOf(document.body);

export const hasText = (text: string) => bodyText().includes(text);

/** Elements whose own text (without descendants' extra text) equals `text`. */
export const elementsWithText = (text: string) =>
  Array.from(document.body.querySelectorAll('*')).filter(
    (element) =>
      textOf(element) === text &&
      !Array.from(element.children).some((child) => textOf(child) === text)
  );
