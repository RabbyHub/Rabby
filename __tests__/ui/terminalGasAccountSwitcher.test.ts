import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountSwitcher } from '@/ui/terminal/pages/More/GasAccount/AccountSwitcher';
import { AddressMenu } from '@/ui/terminal/components/AddressPicker/AddressMenu';
import { gasAccountActions } from '@/ui/state/gasAccount';
import { useGasAccountSign } from '@/ui/views/GasAccount/hooks';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/constant', () => ({
  KEYRING_CLASS: { WATCH: 'watch', GNOSIS: 'gnosis' },
  KEYRING_TYPE: {},
}));
jest.mock('@/ui/views/GasAccount/hooks', () => ({
  useGasAccountSign: jest.fn(),
}));
jest.mock('@/ui/state/gasAccount', () => ({
  gasAccountActions: { discoverRuntimeState: jest.fn().mockResolvedValue({}) },
}));
jest.mock('@/ui/hooks/useBrandIcon', () => ({ useBrandIcon: () => 'brand' }));
jest.mock('@/ui/component/CopyChecked', () => ({ CopyChecked: () => null }));
jest.mock('@/ui/assets/desktop/common', () => ({}));
jest.mock('ui/assets/terminal', () => ({ RcIconPinCC: () => null }));
jest.mock('@/ui/utils', () => ({
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
  splitNumberByStep: (value: string) => value,
}));
jest.mock('@/utils/account', () => ({
  isSameAccount: (a: typeof wallet, b: typeof wallet) =>
    a.address.toLowerCase() === b.address.toLowerCase() &&
    a.brandName === b.brandName &&
    a.type === b.type,
}));
jest.mock('@/ui/store', () => ({
  useRabbySelector: (select: (state: unknown) => unknown) =>
    select({ accountToDisplay: { accountsList: localAccounts } }),
  useRabbyDispatch: () => ({}),
}));
jest.mock('@/ui/hooks/useAccounts', () => ({
  useAccounts: () => ({
    allSortedAccountList: localAccounts,
    highlightedAddresses: [],
    fetchAllAccounts: jest.fn(),
  }),
}));

const wallet = {
  address: '0xabc',
  type: 'hd',
  brandName: 'HD',
  balance: 9876,
  alianName: 'A',
};
const second = { ...wallet, address: '0xdef', balance: 1234, alianName: 'B' };
const localAccounts = [
  wallet,
  second,
  { ...second, type: 'watch', alianName: 'Watch' },
  { ...second, type: 'gnosis', alianName: 'Safe' },
  { ...second, address: '0x123', alianName: 'No gas' },
];

const container = document.createElement('div');
const onSelect = jest.fn();
const trigger = () =>
  container.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
const rows = () =>
  Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-account-option]')
  );
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});

test('Gas Account uses discovery order and gas balances with case-insensitive and fallback keyring matches', () => {
  (useGasAccountSign as jest.Mock).mockReturnValue({
    accountsWithGasAccountBalance: [
      { ...second, brandName: 'legacy', balance: 12.25 },
      { ...wallet, address: '0xABC', brandName: 'hd', balance: 7 },
      { ...second, type: 'watch', balance: 1 },
      { ...second, type: 'gnosis', balance: 1 },
      { ...second, address: '0x456', balance: 1 },
    ],
  });
  act(() =>
    root.render(
      createElement(AccountSwitcher, {
        account: wallet,
        accountId: wallet.address,
        balance: 8.5,
        onSelect,
      })
    )
  );
  expect(trigger().textContent).toBe('A');
  act(() => trigger().click());
  expect(gasAccountActions.discoverRuntimeState).toHaveBeenCalledWith();
  expect(rows().map((row) => row.textContent)).toEqual(['B', 'A']);
  expect(rows()[1].getAttribute('aria-pressed')).toBe('true');
  expect(rows()[1].closest('li')?.textContent).toContain('$8.50');
  expect(container.textContent).toContain('$12.25');
  expect(container.textContent).not.toMatch(/9876|1234/);
  expect(
    container.querySelector('[aria-label="page.terminal.addressSwitcher.pin"]')
  ).toBeNull();
  act(() => rows()[0].click());
  expect(onSelect).toHaveBeenCalledWith(second);
  expect(trigger().getAttribute('aria-expanded')).toBe('false');
});

test('a removed keyring leaves other accounts selectable without displaying their names as current', () => {
  (useGasAccountSign as jest.Mock).mockReturnValue({
    accountsWithGasAccountBalance: [{ ...second, balance: 2 }],
  });
  act(() =>
    root.render(
      createElement(AccountSwitcher, {
        accountId: '0x789',
        balance: 5,
        onSelect,
      })
    )
  );
  expect(trigger().textContent).toBe('page.terminal.more.gasAccount');
  act(() => trigger().click());
  expect(rows()[0].getAttribute('aria-pressed')).toBe('false');
  act(() => rows()[0].click());
  expect(onSelect).toHaveBeenCalledWith(second);
});

test('only one active Gas Account has no switch action', () => {
  (useGasAccountSign as jest.Mock).mockReturnValue({
    accountsWithGasAccountBalance: [{ ...wallet, balance: 2 }],
  });
  act(() =>
    root.render(
      createElement(AccountSwitcher, {
        account: wallet,
        accountId: wallet.address,
        onSelect,
      })
    )
  );
  expect(trigger().disabled).toBe(true);
  expect(trigger().textContent).toBe('A');
});

test('the normal wallet menu keeps all addresses, wallet balances and pins', () => {
  act(() =>
    root.render(createElement(AddressMenu, { account: wallet, onSelect }))
  );
  act(() => trigger().click());
  expect(rows()).toHaveLength(localAccounts.length);
  expect(container.textContent).toContain('$9876.00');
  expect(
    container.querySelectorAll(
      '[aria-label="page.terminal.addressSwitcher.pin"]'
    )
  ).toHaveLength(localAccounts.length);
  expect(gasAccountActions.discoverRuntimeState).not.toHaveBeenCalled();
});
