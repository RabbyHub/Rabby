import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { TokenPicker, tokenKey } from '@/ui/terminal/components/TokenPicker';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/constant', () => ({ KEYRING_TYPE: {} }));
jest.mock('@/ui/hooks/useBrandIcon', () => ({
  useBrandIcon: () => 'wallet-icon',
}));
jest.mock('@/ui/component/TokenWithChain', () => () => null);
jest.mock('ui/assets/terminal', () => ({
  RcIconCloseCC: () => null,
  RcIconSearchCC: () => null,
  RcIconCheckCC: () => null,
}));
jest.mock('@/utils/chain', () => ({
  findChainByServerID: (id: string) => ({
    name: id === 'eth' ? 'Ethereum' : 'Base',
  }),
}));
jest.mock('@/ui/utils/token', () => ({
  getTokenSymbol: (token: TokenItem) => token.symbol,
}));

const token = {
  chain: 'base',
  id: '0xABC',
  symbol: 'USDC',
  amount: 10,
} as TokenItem;
const eth = { ...token, chain: 'eth', id: 'eth', symbol: 'ETH', name: 'Ether' };
const usdc = { ...token, chain: 'eth', name: 'USD Coin', owner_addr: '0xabc' };
const other = { ...token, id: '0xdef', symbol: 'DAI' };
const props = {
  title: 'Select token',
  placeholder: 'Search',
  options: [
    { token, usdValue: 10 },
    { token: other, usdValue: 0.5, disabledReason: 'Low balance' },
    { token: eth, usdValue: 10 },
    {
      token: usdc,
      owner: {
        address: '0xabc',
        alianName: 'wallet.eth',
        type: 'hd',
        brandName: 'HD',
      },
      usdValue: 10,
    },
  ],
  value: tokenKey(token),
  onClose: jest.fn(),
  onSelect: jest.fn(),
};
const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;
let dialog: HTMLDialogElement;
let search: HTMLInputElement;
const rows = () =>
  Array.from(
    container.querySelectorAll<HTMLButtonElement>('button[data-option]')
  );
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

// jsdom has no native modal or Web Animations implementation.
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
    getAnimations: () => [],
  });
  HTMLElement.prototype.scrollIntoView = jest.fn();
  document.body.appendChild(container);
});
afterAll(() => {
  container.remove();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});
beforeEach(() => {
  jest.clearAllMocks();
  root = createRoot(container);
  act(() => root.render(createElement(TokenPicker, props)));
  dialog = container.querySelector('dialog')!;
  search = container.querySelector('input')!;
});
afterEach(() => act(() => root.unmount()));

function typeSearch(value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )!.set!.call(search, value);
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

test('search matches token symbols and names, excluding networks and wallet aliases', () => {
  expect(document.activeElement).toBe(search);
  expect(rows().map((row) => row.getAttribute('aria-current'))).toEqual([
    'true',
    'false',
    'false',
    'false',
  ]);
  typeSearch(' eTh ');
  expect(rows()).toHaveLength(1);
  expect(rows()[0].textContent).toContain('ETH');
  typeSearch('usd coin');
  expect(rows()).toHaveLength(1);
  expect(rows()[0].textContent).toContain('USDC');
  typeSearch('ethereum');
  expect(rows()).toHaveLength(0);
  expect(container.textContent).toContain('component.TokenSelector.noMatch');
  act(() =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="global.Clear"]')!
      .click()
  );
  expect(rows()).toHaveLength(4);
  expect(document.activeElement).toBe(search);
});

test('arrow keys skip disabled tokens, and selecting closes before notifying the owner', () => {
  const down = () =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    );
  rows()[1].click();
  expect(props.onSelect).not.toHaveBeenCalled();
  down();
  expect(document.activeElement).toBe(rows()[0]);
  down();
  expect(document.activeElement).toBe(rows()[2]);
  rows()[2].click();
  expect(dialog.open).toBe(false);
  expect(props.onClose).toHaveBeenCalledTimes(1);
  expect(props.onSelect).toHaveBeenCalledWith(eth);
});

test('Escape cancels without applying a selection', () => {
  const event = new Event('cancel', { cancelable: true });
  dialog.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(props.onClose).toHaveBeenCalledTimes(1);
  expect(props.onSelect).not.toHaveBeenCalled();
});

test('backdrop dismissal requires both the press and click outside', () => {
  search.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  dialog.click();
  expect(dialog.open).toBe(true);
  dialog.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  dialog.click();
  expect(dialog.open).toBe(false);
  expect(props.onSelect).not.toHaveBeenCalled();
});

test('the first choice wins during exit, and unmount discards a pending choice', async () => {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  dialog.getAnimations = () => [({ finished } as unknown) as Animation];
  rows()[0].click();
  rows()[2].click();
  expect(props.onClose).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(props.onSelect).toHaveBeenCalledTimes(1);
  expect(props.onSelect).toHaveBeenCalledWith(token);

  act(() => root.render(createElement(TokenPicker, { ...props, key: 'next' })));
  const next = container.querySelector('dialog')!;
  next.getAnimations = () => [({ finished } as unknown) as Animation];
  rows()[0].click();
  act(() => root.render(null));
  await act(async () => {});
  expect(props.onSelect).toHaveBeenCalledTimes(1);
});
