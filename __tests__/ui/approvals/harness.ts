import React from 'react';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import type { InitialEntry } from 'react-router';

import type { ApprovalsFixture } from './fixture';
import { makeFakeOpenapi } from './fixture';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

(globalThis as any).fetch = async (url: string) => {
  const m = /locales\/([^/]+)\/messages\.json/.exec(url);
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const body = m ? require(`../../../_raw/locales/${m[1]}/messages.json`) : {};
  return { ok: true, json: async () => body };
};

window.matchMedia =
  window.matchMedia ||
  ((query: string) =>
    (({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    } as unknown) as MediaQueryList));

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
(globalThis as any).ResizeObserver =
  (globalThis as any).ResizeObserver || NoopObserver;
(globalThis as any).IntersectionObserver =
  (globalThis as any).IntersectionObserver || NoopObserver;

export type MountedPage = {
  el: HTMLElement;
  root: Root;
  unmount: () => Promise<void>;
};

export type WalletCall = { method: string; args: unknown[] };

/** Chains whose `eth_getCode` reports an EIP-7702 delegation. */
const DELEGATED_CHAINS = new Set(['eth', 'op']);

/**
 * openapi serves the fixture; every other wallet method resolves to undefined
 * and is recorded in `calls`, so a test can read what a page asked to sign.
 */
export function makeFakeWallet(
  fixture: ApprovalsFixture,
  calls: WalletCall[] = []
) {
  const openapi = makeFakeOpenapi(fixture);
  const base: Record<string, any> = {
    openapi,
    requestETHRpc: async (_payload: unknown, chainServerId: string) =>
      DELEGATED_CHAINS.has(chainServerId) ? `0xef0100${'ab'.repeat(20)}` : '0x',
    getPreference: async () => undefined,
  };
  return new Proxy(base, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === 'then') return undefined;
      return async (...args: unknown[]) => {
        calls.push({ method: key, args });
        return undefined;
      };
    },
  });
}

export async function mountPage(
  element: React.ReactElement,
  fixture: ApprovalsFixture,
  initialPath: InitialEntry = '/',
  options: { accountType?: string; calls?: WalletCall[] } = {}
): Promise<MountedPage> {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { WalletProvider } = require('@/ui/utils/WalletContext');
  const { useAccountStore } = require('@/ui/state/account');
  /* eslint-enable @typescript-eslint/no-var-requires */

  useAccountStore.setState({
    currentAccount: {
      address: fixture.address,
      type: options.accountType || 'HD Key Tree',
      brandName: options.accountType || 'HD Key Tree',
    },
  });

  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(
      React.createElement(
        WalletProvider,
        { wallet: makeFakeWallet(fixture, options.calls) },
        React.createElement(
          MemoryRouter,
          { initialEntries: [initialPath] },
          element
        )
      )
    );
  });
  await settle();
  return {
    el,
    root,
    unmount: async () => {
      await act(async () => root.unmount());
      el.remove();
    },
  };
}

/** Let fetches, debounces and effects run until the DOM stops changing. */
export async function settle(ms = 30) {
  let mutations = 0;
  const observer = new MutationObserver((records) => {
    mutations += records.length;
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  try {
    for (let i = 0; i < 20; i++) {
      mutations = 0;
      await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
      });
      if (!mutations) return;
    }
  } finally {
    observer.disconnect();
  }
}

/** Wall time of one synchronous interaction, including React's commit. */
export async function timeAct(fn: () => void) {
  const start = performance.now();
  await act(async () => {
    fn();
  });
  return performance.now() - start;
}

export function click(el: Element) {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true })
  );
}

export const text = (el: Element | null | undefined) =>
  (el?.textContent || '').replace(/\s+/g, ' ').trim();

/** The last element matching `selector` whose text matches `re`. */
export function findByText(
  root: ParentNode,
  selector: string,
  re: RegExp
): HTMLElement {
  const found = Array.from(
    root.querySelectorAll<HTMLElement>(selector)
  ).filter((el) => re.test(text(el)));
  if (!found.length) throw new Error(`no ${selector} matching ${re}`);
  return found[found.length - 1];
}

export async function clickAndSettle(el: Element) {
  await act(async () => click(el));
  await settle(5);
}
