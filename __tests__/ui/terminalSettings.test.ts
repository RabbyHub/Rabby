import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { message } from 'antd';
import { wallet } from '@/ui/wallet';
import { useCurrencyStore } from '@/ui/state/currency';
import { usePermissionStore } from '@/ui/state/permission';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import AutoLock from '@/ui/terminal/pages/More/AutoLock';
import Currency from '@/ui/terminal/pages/More/Currency';
import ConnectedSites from '@/ui/terminal/pages/More/ConnectedSites';

jest.mock('@/i18n', () => ({ changeLanguage: jest.fn() }));
jest.mock('@/utils/env', () => ({
  ...jest.requireActual('@/utils/env'),
  appIsDev: false,
  appIsDebugPkg: false,
}));
jest.mock('@/ui/assets/info-cc.svg', () => ({ ReactComponent: () => null }));
jest.mock('@/ui/state/contactBook', () => ({
  useContactAlias: (address?: string) =>
    address === '0x1234' ? 'Trading' : '',
}));
jest.mock('antd', () => ({
  Tooltip: ({ children }: React.PropsWithChildren) => children,
  message: { error: jest.fn(), success: jest.fn() },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: { rate: string; code: string }) =>
      params?.rate ? params.rate + ' ' + params.code : key,
    i18n: { language: 'en' },
  }),
  Trans: ({ count }: { count: number }) => String(count),
}));
jest.mock('ui/assets/terminal', () => ({
  RcIconSearchCC: () => null,
  RcIconCheckCC: () => null,
  RcIconCloseCC: () => null,
  RcIconChevronRightCC: () => null,
  RcIconPinCC: () => null,
  RcIconPinFillCC: () => null,
  RcIconConnectedSitesCC: () => null,
}));
jest.mock('@/ui/component/FallbackSiteLogo', () => () => null);
jest.mock('@/ui/utils', () => ({
  formatCurrency: jest.fn(),
  splitNumberByStep: (value: string) => value,
}));
jest.mock('@/ui/hooks/useBrandIcon', () => ({ useBrandIcon: () => 'brand' }));
jest.mock('@/ui/component/CopyChecked', () => ({ CopyChecked: () => null }));
jest.mock('@/ui/assets/desktop/common', () => ({}));
jest.mock('@/ui/store', () => ({ useRabbyDispatch: () => ({}) }));
jest.mock('@/ui/hooks/useAccounts', () => ({
  useAccounts: () => ({
    allSortedAccountList: [mainAccount, site.account],
    highlightedAddresses: [],
    fetchAllAccounts: jest.fn(),
  }),
}));
jest.mock('@/ui/hooks/backgroundState/useAccount', () => ({
  useCurrentAccount: () => mainAccount,
}));
jest.mock('@/ui/utils/withAccountChange', () => ({
  useSyncCurrentAccount: jest.fn(),
}));
jest.mock('@/ui/state/account', () => ({
  accountActions: { getCurrentAccountAsync: jest.fn() },
}));
jest.mock('@/utils/chain', () => ({
  ...jest.requireActual('@/utils/chain'),
  waitForLocalMainnetList: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/utils/account', () => ({
  isSameAccount: (a: typeof mainAccount, b: typeof mainAccount) =>
    a.address === b.address && a.type === b.type && a.brandName === b.brandName,
}));
jest.mock('@/ui/wallet', () => ({
  wallet: {
    getPreference: jest.fn(),
    setAutoLockTime: jest.fn(),
    getStorageSnapshot: jest.fn().mockResolvedValue({
      origin: 'background',
      revision: 1,
      state: {
        currency: 'USD',
        currencyList: [
          { code: 'EUR', symbol: '€', usd_rate: 0.85, logo_url: 'eur.png' },
          { code: 'USD', symbol: '$', usd_rate: 1, logo_url: 'usd.png' },
          { code: 'BTC', symbol: '₿', usd_rate: 0.0000112, logo_url: '' },
        ],
      },
    }),
    setStorageItem: jest.fn().mockResolvedValue(undefined),
    syncCurrencyList: jest.fn(),
    getConnectedSites: jest.fn(),
    getCurrentAccount: jest.fn(),
    getConnectedSite: jest.fn(),
    setSiteAccount: jest.fn(),
    setSite: jest.fn(),
    getAddressCacheBalance: jest.fn().mockResolvedValue({ chain_list: [] }),
    getCustomRpcByChain: jest.fn(),
    pingCustomRPC: jest.fn(),
    enableDappAccount: jest.fn(),
    getApproval: jest.fn(),
    rejectAllApprovals: jest.fn(),
    topConnectedSite: jest.fn(),
    unpinConnectedSite: jest.fn(),
    removeConnectedSite: jest.fn(),
    removeAllRecentConnectedSites: jest.fn(),
  },
}));

const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
const mainAccount = {
  address: '0x9876',
  type: 'hd',
  brandName: 'HD',
  alianName: 'Main',
};
const site = {
  chain: 'CUSTOM',
  origin: 'https://swap.example',
  name: 'Swap',
  account: { ...mainAccount, address: '0x1234', alianName: 'Trading' },
};
const pinned = {
  chain: 'ETH',
  origin: 'https://gallery.example',
  name: 'Gallery',
  isTop: true,
};
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find(
    (el) => el.textContent === label
  )!;
const click = (el: HTMLElement) => act(async () => el.click());
const settings = 'page.terminal.settings.';
const bulk = 'page.dashboard.recentConnection.disconnectAll';

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
    getAnimations() {
      return [];
    },
  });
});
beforeEach(() => {
  jest.clearAllMocks();
  root = createRoot(container);
  useWalletStatusStore.setState({
    isInitialized: true,
    isBooted: true,
    isUnlocked: true,
  });
  (wallet.getConnectedSites as jest.Mock).mockResolvedValue([site, pinned]);
  (wallet.getCurrentAccount as jest.Mock).mockResolvedValue(mainAccount);
  (wallet.getConnectedSite as jest.Mock).mockResolvedValue(pinned);
  (wallet.getPreference as jest.Mock).mockResolvedValue(true);
});
afterEach(() => act(() => root.unmount()));
afterAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});

test('uses popup lock intervals in minutes and restores the saved choice on failure', async () => {
  let saved = 60;
  (wallet.getPreference as jest.Mock).mockImplementation(async () => saved);
  (wallet.setAutoLockTime as jest.Mock).mockImplementation(
    async (value: number) => {
      saved = value;
    }
  );
  await act(async () => root.render(createElement(AutoLock)));
  const options = container.querySelectorAll('button');
  expect(options).toHaveLength(6);
  expect(options[4].getAttribute('aria-pressed')).toBe('true');
  await click(options[5]);
  expect(saved).toBe(10);
  (wallet.setAutoLockTime as jest.Mock).mockRejectedValueOnce(
    new Error('failed')
  );
  await click(options[0]);
  expect(wallet.setAutoLockTime).toHaveBeenCalledWith(0);
  expect(message.error).toHaveBeenCalled();
  expect(options[5].getAttribute('aria-pressed')).toBe('true');
});

test('uses currency logos from the store and falls back to symbols for missing or broken images', async () => {
  await act(async () => root.render(createElement(Currency)));
  expect(container.querySelector('[role="status"]')).toBeNull();
  const logos = container.querySelectorAll('button img');
  expect(Array.from(logos, (img) => img.getAttribute('src'))).toEqual([
    'usd.png',
    'eur.png',
  ]);
  expect(button('₿BTC (₿)').querySelector('img')).toBeNull();
  act(() => {
    logos[0].dispatchEvent(new Event('error'));
  });
  expect(button('$USD ($)').querySelector('img')).toBeNull();
  expect(button('EUR (€)').querySelector('img')).toBe(logos[1]);
});

test('searches code and symbol, persists the selected currency and displays its actual rate', async () => {
  await act(async () => root.render(createElement(Currency)));
  const search = (value: string) =>
    act(() => {
      const input = container.querySelector('input')!;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const choices = () =>
    Array.from(container.querySelectorAll('button')).map(
      (el) => el.textContent
    );
  expect(choices()).toEqual(['USD ($)', '₿BTC (₿)', 'EUR (€)']);
  search(' € ');
  expect(choices()).toEqual(['EUR (€)']);
  search('btC');
  expect(choices()).toEqual(['₿BTC (₿)']);
  await click(container.querySelector('button')!);
  expect(wallet.setStorageItem).toHaveBeenCalledWith(
    'currency',
    { currency: 'BTC' },
    []
  );
  expect(container.textContent).toContain('0.0000112 BTC');
});

test('keeps confirmation scoped to the selected origin and forgets it on lock', async () => {
  await act(async () => root.render(createElement(ConnectedSites)));
  const detail = () => container.querySelector('aside')!.textContent;
  expect(detail()).toContain(pinned.origin);
  await click(button(settings + 'disconnect'));
  await click(container.querySelectorAll('li button')[1] as HTMLButtonElement);
  expect(detail()).toContain(settings + 'connectedAddress');
  expect(detail()).toContain(site.account.alianName);
  expect(detail()).toContain(site.chain);
  expect(button('global.Confirm')).toBeUndefined();
  await click(button(settings + 'disconnect'));
  act(() => useWalletStatusStore.setState({ isUnlocked: false }));
  expect(container.textContent).toContain(settings + 'unlock');
  await act(async () => useWalletStatusStore.setState({ isUnlocked: true }));
  expect(button('global.Confirm')).toBeUndefined();
  expect(wallet.removeConnectedSite).not.toHaveBeenCalled();
  await click(button(settings + 'disconnect'));
  await click(button('global.Confirm'));
  expect(wallet.removeConnectedSite).toHaveBeenCalledWith(pinned.origin);
});

test('ignores inactive site accounts, allows pinning and only clears recent connections on confirmation', async () => {
  (wallet.getPreference as jest.Mock).mockResolvedValue(false);
  await act(async () => root.render(createElement(ConnectedSites)));
  await click(container.querySelectorAll('li button')[1] as HTMLButtonElement);
  expect(container.textContent).not.toContain(site.account.alianName);
  await click(button(settings + 'pin'));
  expect(wallet.topConnectedSite).toHaveBeenCalledWith(site.origin);
  await click(button(bulk));
  await click(button('global.Cancel'));
  expect(wallet.removeAllRecentConnectedSites).not.toHaveBeenCalled();
  await click(button(bulk));
  (wallet.getConnectedSites as jest.Mock).mockResolvedValue([pinned]);
  await click(button('global.Confirm'));
  expect(wallet.removeAllRecentConnectedSites).toHaveBeenCalledTimes(1);
  expect(button(bulk).disabled).toBe(true);
  expect(container.textContent).toContain(pinned.origin);
});

test('keeps the selected site after unpinning and drops stale bulk confirmation when connections change', async () => {
  await act(async () => root.render(createElement(ConnectedSites)));
  (wallet.getConnectedSites as jest.Mock).mockResolvedValue([
    site,
    { ...pinned, isTop: false },
  ]);
  await click(button(settings + 'unpin'));
  expect(wallet.unpinConnectedSite).toHaveBeenCalledWith(pinned.origin);
  expect(container.querySelector('aside')!.textContent).toContain(
    pinned.origin
  );
  await click(button(bulk));
  expect(container.querySelector('dialog')).not.toBeNull();
  (wallet.getConnectedSites as jest.Mock).mockResolvedValue([site]);
  await act(async () => usePermissionStore.getState().getWebsites());
  expect(container.querySelector('dialog')).toBeNull();
  expect(wallet.removeAllRecentConnectedSites).not.toHaveBeenCalled();
});

const addressTrigger = () =>
  container.querySelector<HTMLButtonElement>(
    'aside button[aria-label="page.terminal.addressSwitcher.label"]'
  );
const modeSwitch = () =>
  container.querySelector<HTMLButtonElement>('[role="switch"]')!;
const chooseTrading = async () => {
  await click(addressTrigger()!);
  expect(
    container.querySelector('dialog[open] [role="searchbox"]')
  ).not.toBeNull();
  await click(button('Trading'));
};

test('the shared address dialog filters accounts and is dismissed on lock without switching', async () => {
  await act(async () => root.render(createElement(ConnectedSites)));
  await click(addressTrigger()!);
  const dialog = container.querySelector('dialog[open]')!;
  expect(
    dialog.querySelector('[data-option][aria-pressed=true]')?.textContent
  ).toBe('Main');
  const input = dialog.querySelector('input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )!.set!.call(input, '0x1234');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(dialog.querySelectorAll('[data-option]')).toHaveLength(1);
  expect(dialog.querySelector('[data-option]')?.textContent).toBe('Trading');
  act(() => useWalletStatusStore.setState({ isUnlocked: false }));
  expect(container.querySelector('dialog')).toBeNull();
  expect(wallet.setSiteAccount).not.toHaveBeenCalled();
});

test('shows the connected chain and switches only the selected Dapp after rejecting pending requests', async () => {
  (wallet.getApproval as jest.Mock).mockResolvedValueOnce({ id: 'pending' });
  await act(async () => root.render(createElement(ConnectedSites)));
  expect(container.querySelectorAll('li')[0].textContent).toContain('Ethereum');
  expect(container.querySelector('aside')!.textContent).toContain('Ethereum');
  expect(container.querySelectorAll('h1')).toHaveLength(1);
  expect(container.textContent).not.toContain(settings + 'manage');
  expect(container.querySelector('aside')!.textContent).toContain(
    settings + 'dapp'
  );
  expect(container.querySelector('ul')!.previousElementSibling).toBeNull();
  expect(addressTrigger()!.textContent).toBe(mainAccount.alianName);
  expect(modeSwitch().getAttribute('aria-checked')).toBe('true');
  (wallet.getConnectedSites as jest.Mock).mockResolvedValue([
    site,
    { ...pinned, account: { ...site.account, alianName: undefined } },
  ]);
  await chooseTrading();
  expect(wallet.setSiteAccount).toHaveBeenCalledWith({
    origin: pinned.origin,
    account: site.account,
  });
  expect(
    (wallet.rejectAllApprovals as jest.Mock).mock.invocationCallOrder[0]
  ).toBeLessThan(
    (wallet.setSiteAccount as jest.Mock).mock.invocationCallOrder[0]
  );
  expect(wallet.enableDappAccount).not.toHaveBeenCalled();
  expect(addressTrigger()!.textContent).toBe('Trading');
  expect(container.querySelector('li')!.textContent).toContain('Trading');
});

test('only the global switch can enable independent address selection', async () => {
  (wallet.getPreference as jest.Mock).mockResolvedValue(false);
  await act(async () => root.render(createElement(ConnectedSites)));
  expect(modeSwitch().getAttribute('aria-checked')).toBe('false');
  expect(addressTrigger()).toBeNull();
  expect(container.querySelector('aside')!.textContent).toContain(
    settings + 'followCurrent'
  );
  expect(container.querySelector('ul')!.textContent).not.toContain('Trading');
  expect(container.querySelector('ul')!.previousElementSibling).toBeNull();
  await click(modeSwitch());
  expect(container.querySelector('dialog')!.textContent).toContain(
    'page.dashboard.settings.DappAccount.desc'
  );
  await click(button('global.Cancel'));
  expect(wallet.enableDappAccount).not.toHaveBeenCalled();
  (wallet.enableDappAccount as jest.Mock).mockImplementationOnce(
    async (enabled: boolean) => {
      (wallet.getPreference as jest.Mock).mockResolvedValue(enabled);
      (wallet.getConnectedSites as jest.Mock).mockResolvedValue([
        { ...site, account: mainAccount },
        { ...pinned, account: mainAccount },
      ]);
    }
  );
  await click(modeSwitch());
  await click(button('page.dashboard.settings.DappAccount.button'));
  expect(wallet.enableDappAccount).toHaveBeenCalledWith(true);
  expect(wallet.setSiteAccount).not.toHaveBeenCalled();
  expect(modeSwitch().getAttribute('aria-checked')).toBe('true');
  expect(addressTrigger()!.textContent).toBe('Main');
  expect(container.querySelector('ul')!.textContent).toContain('Main');
});

test('disabling warns before clearing all assignments and refreshes both panels', async () => {
  await act(async () => root.render(createElement(ConnectedSites)));
  await click(container.querySelectorAll('li button')[1] as HTMLButtonElement);
  await click(modeSwitch());
  expect(container.querySelector('dialog')!.textContent).toContain(
    settings + 'disableWarning'
  );
  await click(button('global.Cancel'));
  expect(wallet.enableDappAccount).not.toHaveBeenCalled();
  expect(addressTrigger()!.textContent).toBe('Trading');
  (wallet.getApproval as jest.Mock).mockResolvedValueOnce({ id: 'pending' });
  (wallet.enableDappAccount as jest.Mock).mockImplementationOnce(
    async (enabled: boolean) => {
      (wallet.getPreference as jest.Mock).mockResolvedValue(enabled);
    }
  );
  await click(modeSwitch());
  await click(button('global.Confirm'));
  expect(wallet.enableDappAccount).toHaveBeenCalledWith(false);
  expect(
    (wallet.rejectAllApprovals as jest.Mock).mock.invocationCallOrder[0]
  ).toBeLessThan(
    (wallet.enableDappAccount as jest.Mock).mock.invocationCallOrder[0]
  );
  expect(addressTrigger()).toBeNull();
  expect(container.textContent).not.toContain('Trading');
  expect(container.querySelector('aside')!.textContent).toContain(site.origin);
  expect(modeSwitch().getAttribute('aria-checked')).toBe('false');
});

test('the switch works with no connections and drops stale confirmations on lock or external changes', async () => {
  (wallet.getConnectedSites as jest.Mock).mockResolvedValue([]);
  await act(async () => root.render(createElement(ConnectedSites)));
  await click(modeSwitch());
  act(() => useWalletStatusStore.setState({ isUnlocked: false }));
  expect(container.querySelector('dialog')).toBeNull();
  await act(async () => useWalletStatusStore.setState({ isUnlocked: true }));
  expect(container.querySelector('dialog')).toBeNull();
  await click(modeSwitch());
  (wallet.getPreference as jest.Mock).mockResolvedValue(false);
  await click(button('global.Confirm'));
  expect(wallet.enableDappAccount).not.toHaveBeenCalled();
  expect(modeSwitch().getAttribute('aria-checked')).toBe('false');
});

test('following the wallet still allows network switches without setting a Dapp address', async () => {
  (wallet.getPreference as jest.Mock).mockResolvedValue(false);
  await act(async () => root.render(createElement(ConnectedSites)));
  await click(networkTrigger());
  await click(networkOption('Base'));
  expect(wallet.setSite).toHaveBeenCalledWith({ ...pinned, chain: 'BASE' });
  expect(wallet.enableDappAccount).not.toHaveBeenCalled();
  expect(wallet.setSiteAccount).not.toHaveBeenCalled();
});

test('discards address choices on network change or wallet lock', async () => {
  (wallet.getConnectedSite as jest.Mock).mockResolvedValueOnce({
    ...pinned,
    chain: 'OTHER',
  });
  await act(async () => root.render(createElement(ConnectedSites)));
  await chooseTrading();
  expect(wallet.setSiteAccount).not.toHaveBeenCalled();
  (wallet.getApproval as jest.Mock).mockImplementationOnce(async () => {
    useWalletStatusStore.setState({ isUnlocked: false });
  });
  await chooseTrading();
  expect(wallet.setSiteAccount).not.toHaveBeenCalled();
});

const networkTrigger = () =>
  container.querySelector<HTMLButtonElement>(
    'aside button[aria-label="page.terminal.network.trigger"]'
  )!;
const networkOption = (name: string) =>
  Array.from(
    container.querySelectorAll<HTMLButtonElement>('dialog button[data-option]')
  ).find((el) => el.textContent?.startsWith(name))!;

test('switches only the selected Dapp network, keeps its address and refreshes the list and details', async () => {
  const latest = { ...site, isConnected: true, name: 'Updated Swap' };
  (wallet.getConnectedSite as jest.Mock).mockResolvedValue(latest);
  (wallet.getApproval as jest.Mock).mockResolvedValueOnce({ id: 'pending' });
  (wallet.getCustomRpcByChain as jest.Mock).mockResolvedValueOnce({
    url: 'https://rpc.example',
  });
  (wallet.pingCustomRPC as jest.Mock).mockResolvedValueOnce(false);
  await act(async () => root.render(createElement(ConnectedSites)));
  await click(container.querySelectorAll('li button')[1] as HTMLButtonElement);
  await click(networkTrigger());
  expect(wallet.getAddressCacheBalance).toHaveBeenCalledWith(
    site.account.address
  );
  const updated = { ...latest, chain: 'ETH' };
  (wallet.getConnectedSites as jest.Mock).mockResolvedValue([updated, pinned]);
  await click(networkOption('Ethereum'));
  expect(wallet.setSite).toHaveBeenCalledTimes(1);
  expect(wallet.setSite).toHaveBeenCalledWith(updated);
  expect(
    (wallet.rejectAllApprovals as jest.Mock).mock.invocationCallOrder[0]
  ).toBeLessThan((wallet.setSite as jest.Mock).mock.invocationCallOrder[0]);
  expect(wallet.enableDappAccount).not.toHaveBeenCalled();
  expect(wallet.setSiteAccount).not.toHaveBeenCalled();
  expect(wallet.pingCustomRPC).toHaveBeenCalledWith('ETH');
  expect(message.error).toHaveBeenCalledWith(
    'page.dashboard.recentConnection.rpcUnavailable'
  );
  expect(container.querySelectorAll('li')[1].textContent).toContain('Ethereum');
  expect(networkTrigger().textContent).toBe('Ethereum');
  expect(container.querySelector('aside')!.textContent).toContain(site.origin);
});

test('selecting the active network, a stale connection, or locking the wallet never writes a network change', async () => {
  await act(async () => root.render(createElement(ConnectedSites)));
  await click(networkTrigger());
  expect(networkOption('Ethereum').getAttribute('aria-current')).toBe('true');
  await click(networkOption('Ethereum'));
  expect(wallet.getConnectedSite).not.toHaveBeenCalled();
  await click(networkTrigger());
  (wallet.getConnectedSite as jest.Mock).mockResolvedValueOnce(undefined);
  await click(networkOption('Base'));
  expect(wallet.rejectAllApprovals).not.toHaveBeenCalled();
  await click(networkTrigger());
  act(() => useWalletStatusStore.setState({ isUnlocked: false }));
  expect(container.querySelector('dialog')).toBeNull();
  expect(wallet.setSite).not.toHaveBeenCalled();
});

test('does not restore a Dapp disconnected while dismissing an old network approval', async () => {
  (wallet.getConnectedSite as jest.Mock)
    .mockResolvedValueOnce(pinned)
    .mockResolvedValueOnce(undefined);
  (wallet.getApproval as jest.Mock).mockResolvedValueOnce({ id: 'pending' });
  await act(async () => root.render(createElement(ConnectedSites)));
  await click(networkTrigger());
  await click(networkOption('Base'));
  expect(wallet.rejectAllApprovals).toHaveBeenCalledTimes(1);
  expect(wallet.setSite).not.toHaveBeenCalled();
});

test('lock intervals appear before the saved value without selecting Never by default', async () => {
  let finish!: (value: number) => void;
  (wallet.getPreference as jest.Mock).mockReturnValueOnce(
    new Promise<number>((resolve) => {
      finish = resolve;
    })
  );
  useWalletStatusStore.setState({ isInitialized: false });
  await act(async () => root.render(createElement(AutoLock)));
  expect(container.querySelectorAll('button:disabled')).toHaveLength(6);
  expect(wallet.getPreference).not.toHaveBeenCalled();
  await act(async () => useWalletStatusStore.setState({ isInitialized: true }));
  const options = container.querySelectorAll('button');
  expect(options).toHaveLength(6);
  expect(container.querySelector('[aria-pressed="true"]')).toBeNull();
  expect(container.textContent).not.toContain('global.Loading');
  await click(options[0]);
  expect(wallet.setAutoLockTime).not.toHaveBeenCalled();
  await act(async () => finish(0));
  expect(options[0].getAttribute('aria-pressed')).toBe('true');
  expect(options[0].disabled).toBe(false);
});

test('connection layout is visible while the address mode is unknown, without exposing old connections', async () => {
  let finish!: (value: boolean) => void;
  (wallet.getPreference as jest.Mock).mockReturnValueOnce(
    new Promise<boolean>((resolve) => {
      finish = resolve;
    })
  );
  await act(async () => root.render(createElement(ConnectedSites)));
  expect(container.querySelector('aside')?.textContent).toContain(
    settings + 'connectedAddress'
  );
  expect(container.textContent).toContain('page.signTx.chain');
  expect(container.textContent).not.toMatch(
    /global.Loading|noConnectedDapps|swap.example|Gallery|Trading|followCurrent/
  );
  expect(button(bulk).disabled).toBe(true);
  expect(button(settings + 'disconnect').disabled).toBe(true);
  expect(container.querySelector('[role="switch"]')).toBeNull();
  await act(async () => finish(true));
  expect(container.querySelector('aside')?.textContent).toContain(
    pinned.origin
  );
  expect(button(bulk).disabled).toBe(false);
});

test('display currency keeps the search field and grid while the first list is syncing', async () => {
  await useCurrencyStore.persist.hydrate();
  const { currencyList } = useCurrencyStore.getState();
  let finish!: () => void;
  (wallet.syncCurrencyList as jest.Mock).mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    })
  );
  try {
    useCurrencyStore.setState({ currencyList: [] });
    await act(async () => root.render(createElement(Currency)));
    const search = container.querySelector('input');
    expect(search).not.toBeNull();
    expect(container.querySelector('button:disabled')).not.toBeNull();
    expect(container.textContent).not.toMatch(
      /global.Loading|global.tryAgain|noData/
    );
    await act(async () => {
      useCurrencyStore.setState({ currencyList });
      finish();
    });
    expect(container.querySelector('input')).toBe(search);
    expect(container.querySelector('button:enabled')).not.toBeNull();
  } finally {
    act(() => useCurrencyStore.setState({ currencyList }));
  }
});
