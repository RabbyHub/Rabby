import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from '@/ui/query';
import GasAccount from '@/ui/terminal/pages/More/GasAccount';
import { Withdraw } from '@/ui/terminal/pages/More/GasAccount/Withdraw';
import { submitWithdrawal } from '@/ui/terminal/pages/More/GasAccount/transactions';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: { fee: string; amount: string }) =>
      vars ? [key, vars.fee, vars.amount].join(' ') : key,
  }),
}));
jest.mock('@/ui/assets/info-cc.svg', () => ({ ReactComponent: () => null }));
jest.mock('@/ui/assets/icon-back-cc.svg', () => ({
  ReactComponent: () => null,
}));
jest.mock('@/ui/hooks/useAccounts', () => {
  const fetchAllAccounts = jest.fn();
  return {
    useAccounts: () => ({ fetchAllAccounts, allSortedAccountList: [] }),
  };
});
jest.mock('@/ui/hooks/backgroundState/useAccount', () => ({
  useCurrentAccount: () => null,
}));
jest.mock('@/ui/utils/withAccountChange', () => ({
  useSyncCurrentAccount: jest.fn(),
}));
jest.mock('@/ui/state/account', () => ({
  accountActions: { getCurrentAccountAsync: jest.fn() },
}));
jest.mock('@/ui/state/gasAccount', () => ({
  gasAccountActions: { discoverRuntimeState: jest.fn() },
}));
jest.mock('@/ui/state/walletStatus', () => ({
  useWalletStatusStore: () => true,
}));
jest.mock('@/ui/hooks/useMiniApprovalDirectSign', () => ({}));
jest.mock('@/ui/views/GasAccount/hooks', () => ({
  useGasAccountSign: () => ({ sig: 'session', accountId: '0xaaa' }),
  useGasAccountInfo: () => mockGasInfo(),
  useGasAccountMethods: () => ({}),
  useGasAccountRefresh: () => ({}),
  useGasAccountHistoryRefresh: () => ({}),
}));
jest.mock('@/ui/views/GasAccount/hooks/context', () => ({
  GasAccountHistoryRefreshIdProvider: ({ children }: React.PropsWithChildren) =>
    children,
}));
jest.mock('@/ui/terminal/pages/More/GasAccount/AccountSwitcher', () => ({
  AccountSwitcher: () => null,
}));
jest.mock('@/ui/terminal/pages/More/GasAccount/Records', () => ({
  Records: () => null,
  PendingRecords: () => null,
}));
jest.mock('@/ui/terminal/pages/More/GasAccount/Deposit', () => ({
  Deposit: () => null,
  DepositForm: () => null,
}));
jest.mock('@/ui/terminal/pages/More/GasAccount/balance', () => ({
  useGasBalance: () => ({}),
}));
jest.mock('@/constant', () => ({ KEYRING_TYPE: {} }));
jest.mock('@/ui/hooks/useBrandIcon', () => ({
  useBrandIcon: ({ type }: { type: string }) => type,
}));
jest.mock('ui/assets/terminal', () => ({
  RcIconCloseCC: () => null,
  RcIconSearchCC: () => null,
  RcIconCheckCC: () => null,
  RcIconChatCC: () => null,
}));
jest.mock('@/utils/account', () => ({
  isSameAccount: (a: { address: string }, b: { address: string }) =>
    a.address.toLowerCase() === b.address.toLowerCase(),
}));
jest.mock('@/utils/chain', () => ({
  waitForLocalMainnetList: jest.fn(),
  findChainByServerID: (name: string) => ({
    id: name === 'Polygon' ? 137 : 8453,
    name,
    nativeTokenSymbol: name === 'Polygon' ? 'POL' : 'ETH',
  }),
}));
jest.mock('@/ui/state/accountToDisplay', () => ({
  useAccountToDisplayStore: () => [
    { address: '0xaaa', alianName: 'Main', type: 'seed' },
    { address: '0xbbb', alianName: 'Savings', type: 'hardware' },
    { address: '0xccc', alianName: 'No limit', type: 'seed' },
  ],
}));
jest.mock('@/ui/utils/WalletContext', () => ({
  useWallet: () => ({
    getGasAccountSig: async () => ({ sig: 'session', accountId: '0xaaa' }),
    openapi: { getWithdrawList: mockList },
  }),
}));
jest.mock('@/ui/views/GasAccount/components/depositUtils', () => ({}));
jest.mock(
  '@/ui/views/GasAccount/components/GasAccountDepositTokenForm.utils',
  () => ({})
);
jest.mock('@/utils/gasAccount', () => ({}));
jest.mock('@/ui/terminal/pages/More/GasAccount/transactions', () => ({
  ...jest.requireActual('@/ui/terminal/pages/More/GasAccount/transactions'),
  submitWithdrawal: jest.fn(),
}));

const mockGasInfo = jest.fn();
const mockList = jest.fn();
const destination = (address: string, chain: string, limit: number) => ({
  recharge_addr: address,
  total_withdraw_limit: limit,
  recharge_chain_list: [
    {
      chain_id: chain,
      withdraw_limit: limit,
      withdraw_fee: 0,
      l1_balance: 100,
    },
  ],
});
const container = document.createElement('div');
const withdrawButton = () =>
  Array.from(container.querySelectorAll('button')).find((button) =>
    button.textContent?.startsWith('page.terminal.gas.withdraw')
  );
let root: ReturnType<typeof createRoot>;
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

beforeAll(() => {
  Object.assign(window, {
    ResizeObserver: jest.fn(() => ({
      observe: jest.fn(),
      unobserve: jest.fn(),
      disconnect: jest.fn(),
    })),
  });
  Object.assign(crypto, { randomUUID: () => 'withdraw-test' });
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
  document.body.appendChild(container);
});
afterAll(() => {
  container.remove();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
});

type Destinations = ReturnType<typeof destination>[];
async function render(list: Destinations | Promise<Destinations>) {
  mockList.mockResolvedValue(list);
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: createQueryClient() },
        createElement(Withdraw, {
          address: '0xaaa',
          sig: 'session',
          balance: 10,
          busy: false,
          setBusy: jest.fn(),
          onSuccess: jest.fn(),
          canContinue: () => true,
        })
      )
    )
  );
  await act(async () => jest.advanceTimersByTime(1));
}

test.each([0, undefined])(
  'withdrawal opens with balance %s but cannot submit',
  async (balance) => {
    mockGasInfo.mockReturnValue({
      value:
        balance == null
          ? undefined
          : {
              account: { id: '0xaaa', balance, withdrawable_balance: balance },
            },
    });
    mockList.mockResolvedValue([destination('0xaaa', 'Base', 5)]);
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: createQueryClient() },
          createElement(GasAccount)
        )
      )
    );
    const entry = withdrawButton()!;
    expect(entry.disabled).toBe(false);
    await act(async () => entry.click());
    await act(async () => jest.advanceTimersByTime(1));
    expect(container.querySelector('h1')?.textContent).toBe(
      'page.terminal.gas.withdraw'
    );
    expect(container.textContent).toContain(balance == null ? '—' : '$0.00');
    expect(container.textContent).toContain('Base');
    expect(withdrawButton()!.disabled).toBe(true);
    act(() => withdrawButton()!.click());
    expect(submitWithdrawal).not.toHaveBeenCalled();
  }
);

test('only eligible local recipients appear and selecting one updates the network, summary and submitted address', async () => {
  await render([
    destination('0xBbB', 'Ethereum', 3),
    {
      ...destination('0xAAA', 'Base', 8),
      recharge_chain_list: [
        {
          chain_id: 'OP',
          withdraw_limit: 5,
          withdraw_fee: 0.5,
          l1_balance: 100,
        },
        {
          chain_id: 'Base',
          withdraw_limit: 8,
          withdraw_fee: 0,
          l1_balance: 100,
        },
        {
          chain_id: 'Polygon',
          withdraw_limit: 0,
          withdraw_fee: 0,
          l1_balance: 100,
        },
      ],
    },
    destination('0xccc', 'Base', 0),
    destination('0xddd', 'Base', 10),
  ]);
  const trigger = container.querySelector<HTMLButtonElement>(
    '[aria-haspopup="dialog"]'
  )!;
  expect(container.querySelector('select')).toBeNull();
  expect(trigger.textContent).toBe('Main');
  expect(trigger.querySelector('img')?.getAttribute('src')).toBe('seed');
  const network = container.querySelectorAll<HTMLButtonElement>(
    '[aria-haspopup="dialog"]'
  )[1];
  const rows = () =>
    container.querySelectorAll<HTMLButtonElement>('[data-option]');
  expect(network.textContent).toContain('Base');
  expect(container.textContent).not.toContain('Polygon');
  act(() => network.click());
  expect(rows()).toHaveLength(3);
  expect(rows()[0].getAttribute('aria-current')).toBe('true');
  expect(rows()[0].textContent).toContain('Base');
  expect(rows()[2].disabled).toBe(true);
  act(() => rows()[1].click());
  expect(network.textContent).toContain('OP');
  expect(network.textContent).toContain('$5.00');
  expect(container.querySelector('dl')).toBeNull();
  expect(container.querySelector('[aria-busy]')?.textContent).toBe(
    'page.terminal.gas.arrivalAfterFee $0.50 $4.50'
  );
  act(() => trigger.click());
  expect(rows()).toHaveLength(2);
  expect(rows()[0].getAttribute('aria-current')).toBe('true');
  expect(rows()[1].textContent).toContain('Savings');
  expect(rows()[1].textContent).toContain('$3.00');
  expect(container.textContent).not.toContain('0x');
  const input = container.querySelector('input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )!.set!.call(input, '0xBb');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(rows()).toHaveLength(1);
  act(() => rows()[0].click());
  expect(container.querySelector('dialog')).toBeNull();
  expect(trigger.textContent).toBe('Savings');
  expect(trigger.querySelector('img')?.getAttribute('src')).toBe('hardware');
  expect(network.textContent).toContain('Ethereum');
  expect(network.disabled).toBe(true);
  expect(container.querySelector('[aria-busy]')?.textContent).toBe(
    'page.terminal.gas.arrivalAfterFee $0.00 $3.00'
  );
  await act(async () => withdrawButton()!.click());
  expect(submitWithdrawal).toHaveBeenCalledWith(
    expect.objectContaining({
      recipient: '0xBbB',
      chain: expect.objectContaining({ chain_id: 'Ethereum' }),
    })
  );
});

test('a sole recipient remains visible with its icon and no picker', async () => {
  await render([destination('0xaaa', 'Base', 5)]);
  const trigger = container.querySelector('button')!;
  expect(trigger.textContent).toBe('Main');
  expect(trigger.disabled).toBe(true);
  expect(trigger.querySelector('img')).not.toBeNull();
  expect(container.querySelector('[aria-haspopup]')).toBeNull();
});

test.each([' BASE ', '8453', 'eth'])(
  'network search for %s selects and submits the matching network',
  async (keyword) => {
    const main = destination('0xaaa', 'Polygon', 8);
    main.recharge_chain_list.push({
      chain_id: 'Base',
      withdraw_limit: 4,
      withdraw_fee: 0.2,
      l1_balance: 100,
    });
    await render([main]);
    const network = container.querySelector<HTMLButtonElement>(
      '[aria-haspopup="dialog"]'
    )!;
    act(() => network.click());
    const input = container.querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!.call(input, keyword);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const rows = container.querySelectorAll<HTMLButtonElement>('[data-option]');
    expect(rows).toHaveLength(1);
    act(() => rows[0].click());
    expect(container.querySelector('dialog')).toBeNull();
    expect(network.textContent).toContain('Base');
    await act(async () => withdrawButton()!.click());
    expect(submitWithdrawal).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: '0xaaa',
        chain: main.recharge_chain_list[1],
      })
    );
  }
);

test('no eligible network prevents submission', async () => {
  const main = destination('0xaaa', 'Base', 8);
  main.recharge_chain_list[0].withdraw_limit = 0;
  await render([main]);
  expect(container.textContent).toContain(
    'page.gasAccount.withdrawPopup.noEligibleChain'
  );
  expect(withdrawButton()).toBeUndefined();
});

test('the form mounts before limits arrive and fills the same fields without allowing premature submission', async () => {
  let resolve!: (list: Destinations) => void;
  await render(
    new Promise<Destinations>((done) => {
      resolve = done;
    })
  );
  // The hint beside a label is a button too, and stays usable.
  const fields = Array.from(
    container.querySelectorAll<HTMLButtonElement>('button:not([aria-label])')
  );
  expect(fields).toHaveLength(3);
  expect(fields.every((button) => button.disabled)).toBe(true);
  expect(container.textContent).toContain(
    'page.gasAccount.withdrawPopup.recipientAddress'
  );
  expect(container.textContent).toContain('page.terminal.gas.receiveNetwork');
  expect(container.textContent).not.toMatch(/noEligible|\$/);
  const summary = container.querySelector('[aria-busy]')!;
  expect(summary.getAttribute('aria-busy')).toBe('true');
  expect(summary.textContent).toBe('');
  act(() => fields[2].click());
  expect(submitWithdrawal).not.toHaveBeenCalled();

  await act(async () => resolve([destination('0xaaa', 'Base', 5)]));
  await act(async () => jest.advanceTimersByTime(1));
  expect(container.querySelector('[aria-busy]')).toBe(summary);
  expect(summary.getAttribute('aria-busy')).toBe('false');
  expect(fields[0].textContent).toBe('Main');
  expect(fields[1].textContent).toContain('Base');
  expect(fields[2].textContent).toContain('$5.00');
  expect(fields[2].disabled).toBe(false);
});

test.each(['hover', 'focus'])(
  'the network label explains the limit on %s and the net amount sits below the picker',
  async (interaction) => {
    await render([destination('0xaaa', 'Base', 5)]);
    const hint = 'page.gasAccount.withdrawPopup.riskMessageFromChain';
    expect(container.textContent).not.toContain(hint);
    const icon = container.querySelector<HTMLElement>(
      '[aria-label="' + hint + '"]'
    )!;
    expect(icon.parentElement?.textContent).toBe(
      'page.terminal.gas.receiveNetwork'
    );
    const networkField = icon.parentElement!.parentElement!;
    expect(networkField.nextElementSibling?.textContent).toContain(
      'page.terminal.gas.arrivalAfterFee'
    );
    act(() => {
      if (interaction === 'focus') icon.focus();
      else icon.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await act(async () => jest.advanceTimersByTime(250));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(hint);
  }
);
