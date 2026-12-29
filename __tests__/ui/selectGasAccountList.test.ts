import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

let mockAccounts: any[] = [];
let mockDiscovered: any[] = [];
const mockGetGasAccountInfoV2 = jest.fn();
const mockWallet = {
  openapi: { getGasAccountInfoV2: mockGetGasAccountInfoV2 },
};

jest.mock('@/constant', () => ({
  KEYRING_CLASS: {
    WATCH: 'Watch Address',
    GNOSIS: 'Gnosis',
    CoboArgus: 'CoboArgus',
  },
  KEYRING_TYPE: {},
  BRAND_ALIAN_TYPE_TEXT: {},
}));
jest.mock('@/ui/store', () => ({
  useRabbySelector: (selector: any) =>
    selector({
      accountToDisplay: { accountsList: mockAccounts },
      gasAccount: { accountsWithGasAccountBalance: mockDiscovered },
    }),
  useRabbyDispatch: () => ({}),
}));
jest.mock('@/ui/utils', () => ({
  formatUsdValue: (value: number) => `$${value}`,
  useAlias: () => ['alias'],
  useWallet: () => mockWallet,
  getUiType: () => ({ isTab: false, isDesktop: false }),
}));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
// Signing UI pulled in by other hooks in the same module; not used here.
jest.mock(
  '@/ui/views/Approval/components/MiniPersonalMessgae/MiniSignPersonalMessage',
  () => ({ personalMessagePromise: jest.fn() })
);
jest.mock('@/ui/hooks/useMiniApprovalDirectSign', () => ({
  supportedDirectSign: jest.fn(),
  supportedHardwareDirectSign: jest.fn(),
}));
jest.mock('@/ui/component/MiniSignV2', () => ({ SignatureSteps: {} }));
jest.mock('@/ui/hooks/useAccounts', () => ({ useAccounts: () => ({}) }));
jest.mock('@/ui/utils/sendPersonalMessage', () => ({
  sendPersonalMessage: jest.fn(),
}));
jest.mock('@/ui/hooks/useBrandIcon', () => ({ useBrandIcon: () => '' }));
jest.mock('@/ui/component/CopyChecked', () => ({ CopyChecked: () => null }));
jest.mock('@/ui/component', () => {
  const { createElement: h } = jest.requireActual('react');
  return {
    AddressViewer: ({ address }: any) =>
      h('span', { 'data-address': true }, address),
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
    onChange.mockReset();
    mockGetGasAccountInfoV2.mockReset();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  const render = async () => {
    await act(async () =>
      root.render(
        React.createElement(SelectGasAccountList, {
          isGasAccount: true,
          onChange,
        })
      )
    );
    return [...container.querySelectorAll('[data-row]')] as HTMLElement[];
  };

  it('lists every usable address, gas account balances first', async () => {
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

    const rows = await render();

    expect(rows.map((row) => row.textContent)).toEqual([
      'alias0xc$9',
      'alias0xa$2',
      'alias0xb',
      'alias0xd',
    ]);
    act(() => rows[2].click());
    expect(onChange).toHaveBeenCalledWith(mockAccounts[1]);
    // discovery covers this many addresses, so nothing is left to query
    expect(mockGetGasAccountInfoV2).not.toHaveBeenCalled();
  });

  it('sorts addresses outside the discovery limit by their balance too', async () => {
    mockAccounts = Array.from({ length: 24 }, (_, i) =>
      account(`0x${i}`, 100 - i)
    );
    mockDiscovered = [{ ...account('0x3', 0), balance: 5 }];
    mockGetGasAccountInfoV2.mockImplementation(async ({ id }) => {
      if (id === '0x21') {
        throw new Error('network error');
      }
      return {
        account: {
          balance: id === '0x23' ? 8 : id === '0x22' ? 2 : 0,
          no_register: id === '0x20',
        },
      };
    });

    const rows = await render();

    expect(rows).toHaveLength(24);
    expect(rows.slice(0, 5).map((row) => row.textContent)).toEqual([
      'alias0x23$8',
      'alias0x3$5',
      'alias0x22$2',
      'alias0x0',
      'alias0x1',
    ]);
    expect(rows[23].textContent).toBe('alias0x21');
    const queried = mockGetGasAccountInfoV2.mock.calls.map(([{ id }]) => id);
    expect(queried).toHaveLength(23);
    expect(queried).not.toContain('0x3');
  });

  it('shows an empty state when no address can be used', async () => {
    mockAccounts = [account('0xe', 1, 'Watch Address')];

    expect(await render()).toHaveLength(0);
    expect(container.querySelector('[data-empty]')?.textContent).toBe(
      'page.manageAddress.no-address'
    );
  });
});
