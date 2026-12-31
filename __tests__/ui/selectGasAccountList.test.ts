import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

let mockAccounts: any[] = [];
let mockDiscovered: any[] = [];
let mockGasAccount: any;
const mockLogin = jest.fn();
const mockUseGasAccountInfoV2 = jest.fn();

jest.mock('@/ui/store', () => ({
  useRabbySelector: (selector: any) =>
    selector({ accountToDisplay: { accountsList: mockAccounts } }),
}));
jest.mock('@/ui/utils', () => ({
  formatUsdValue: (value: number) => `$${value}`,
  useAlias: () => ['alias'],
}));
jest.mock('@/ui/hooks/backgroundState/useAccount', () => ({
  useCurrentAccount: () => undefined,
}));
jest.mock('@/ui/hooks/useBrandIcon', () => ({ useBrandIcon: () => '' }));
jest.mock('@/ui/component/CopyChecked', () => ({ CopyChecked: () => null }));
jest.mock('@/ui/component', () => {
  const { createElement: h } = jest.requireActual('react');
  return {
    AddressViewer: ({ address }: any) =>
      h('span', { 'data-address': true }, address),
    Popup: ({ children }: any) => h('div', null, children),
    Empty: ({ title }: any) => h('div', { 'data-empty': true }, title),
    Item: ({ children, right, onClick }: any) =>
      h('div', { 'data-row': true, onClick }, children, right),
  };
});
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-virtuoso', () => {
  const { createElement: h, Fragment } = jest.requireActual('react');
  return {
    Virtuoso: ({ data, itemContent, computeItemKey }: any) =>
      data.map((row: any, index: number) =>
        h(
          Fragment,
          { key: computeItemKey(index, row) },
          itemContent(index, row)
        )
      ),
  };
});
jest.mock('@/ui/views/GasAccount/hooks', () => ({
  useGasAccountSign: () => ({
    account: mockGasAccount,
    accountsWithGasAccountBalance: mockDiscovered,
  }),
  useGasAccountMethods: () => ({ login: mockLogin }),
  useGasAccountInfoV2: (args: any) => mockUseGasAccountInfoV2(args),
}));

import { GasAccountLoginPopup } from '@/ui/views/GasAccount/components/GasAccountLoginPopup';
import { SelectGasAccountList } from '@/ui/views/GasAccount/components/SelectGasAccountList';

const account = (address: string, balance: number, type = 'HD Key Tree') => ({
  address,
  balance,
  type,
  brandName: type,
});

describe('SelectGasAccountList', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onChange = jest.fn();

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockAccounts = [];
    mockDiscovered = [];
    mockGasAccount = undefined;
    mockLogin.mockReset().mockResolvedValue('0xsig');
    onChange.mockReset();
    mockUseGasAccountInfoV2.mockReset().mockReturnValue({ value: undefined });
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  const render = () => {
    act(() =>
      root.render(
        React.createElement(SelectGasAccountList, {
          isGasAccount: true,
          onChange,
        })
      )
    );
    return [...container.querySelectorAll('[data-row]')] as HTMLElement[];
  };

  it('lists every usable address, gas account balances first', () => {
    mockAccounts = [
      account('0xa', 1),
      account('0xb', 300),
      account('0xc', 20),
      account('0xd', 50),
      account('0xe', 999, 'Watch Address'),
      account('0xf', 999, 'Gnosis'),
      account('0x1', 999, 'CoboArgus'),
    ];
    mockDiscovered = [
      { ...account('0xC', 0), balance: 9 },
      { ...account('0xA', 0), balance: 2 },
    ];

    const rows = render();

    expect(rows.map((row) => row.textContent)).toEqual([
      'alias0xc$9',
      'alias0xa$2',
      'alias0xb',
      'alias0xd',
    ]);
    act(() => rows[2].click());
    expect(onChange).toHaveBeenCalledWith(mockAccounts[1]);
  });

  it('queries only the addresses discovery returned no balance for', () => {
    mockAccounts = [account('0xa', 3), account('0xb', 2), account('0xc', 1)];
    mockDiscovered = [{ ...account('0xa', 0), balance: 9 }];
    mockUseGasAccountInfoV2.mockImplementation(({ address, enabled }) => ({
      value: enabled
        ? { account: { balance: 5, no_register: address === '0xc' } }
        : undefined,
    }));

    expect(render().map((row) => row.textContent)).toEqual([
      'alias0xa$9',
      'alias0xb$5',
      'alias0xc',
    ]);
    expect(mockUseGasAccountInfoV2).toHaveBeenCalledWith({
      address: '0xa',
      enabled: false,
    });
  });

  it('shows an empty state when no address can be used', () => {
    mockAccounts = [account('0xe', 1, 'Watch Address')];

    expect(render()).toHaveLength(0);
    expect(container.querySelector('[data-empty]')?.textContent).toBe(
      'page.manageAddress.no-address'
    );
  });

  it('marks the current gas account and only signs in to another one', async () => {
    mockAccounts = [
      account('0xa', 3),
      account('0xa', 2, 'Ledger Hardware'),
      account('0xb', 1),
    ];
    mockGasAccount = account('0xA', 0, 'Ledger Hardware');
    const onCancel = jest.fn();
    act(() =>
      root.render(
        React.createElement(GasAccountLoginPopup, { open: true, onCancel })
      )
    );
    const rows = [...container.querySelectorAll('[data-row]')] as HTMLElement[];

    expect(rows.map((row) => !!row.querySelector('img'))).toEqual([
      false,
      true,
      false,
    ]);

    await act(async () => rows[1].click());
    expect(mockLogin).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);

    await act(async () => rows[2].click());
    expect(mockLogin).toHaveBeenCalledTimes(1);
    expect(mockLogin.mock.calls[0][0]).toBe(mockAccounts[2]);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
