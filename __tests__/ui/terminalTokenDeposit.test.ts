import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';

import TokenDepositPanel from '@/ui/terminal/pages/Perps/components/TokenDepositPanel';
import { ellipsis } from '@/ui/utils/address';
import { submitPerpsFunding } from '@/ui/terminal/pages/Perps/funding';
import { recheckFunding } from '@/ui/terminal/pages/Perps/tokenDeposit';

const mockWallet = { getTransactionHistory: jest.fn() };
jest.mock('@/ui/utils', () => ({ useWallet: () => mockWallet }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split('.').pop() }),
}));
jest.mock('@/ui/terminal/pages/Perps/funding', () => ({
  submitPerpsFunding: jest.fn(),
}));
jest.mock('@/ui/terminal/pages/Perps/tokenDeposit', () => ({
  FundingError: class extends Error {},
  loadFunding: async () => ({
    token: { symbol: 'USDC', decimals: 6 },
    chain: { id: 42161, name: 'Arbitrum', nativeTokenSymbol: 'ETH' },
    max: { lte: () => false, toFixed: () => '12' },
    available: 12,
    direct: true,
    accountName: 'Main Wallet',
    perpsBalance: 1750,
  }),
  amountIssue: (_: unknown, amount: string) => (amount ? undefined : 'invalid'),
  formatDepositRoute: () => 'Arbitrum USDC → Perps',
  previewFundingReceive: async (
    _w: unknown,
    _a: unknown,
    _f: unknown,
    amount: string
  ) => ({
    usdc: amount,
  }),
  reviewFunding: async (
    _w: unknown,
    _a: unknown,
    _f: unknown,
    amount: string
  ) => ({
    revision: 'r',
    expires: Date.now() + 30000,
    gas: { toFixed: () => '0.001' },
    maxGasWei: '2000000000000000',
    amount,
    prepared: { usdc: amount, txs: [{}] },
  }),
  recheckFunding: jest.fn(),
}));
const account = {
  address: '0x' + 'aa'.repeat(20),
  type: 'Simple Key Pair',
  brandName: 'test',
};
const hash = '0x' + '12'.repeat(32);
const refresh = jest.fn(async () => undefined);
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
let root: ReturnType<typeof createRoot>, container: HTMLDivElement;
const click = (text: string) =>
  Array.from(container.querySelectorAll('button'))
    .find((b) => b.textContent === text)!
    .click();

beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  container = document.createElement('div');
  root = createRoot(container);
  await act(async () =>
    root.render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(TokenDepositPanel, {
          account,
          chainId: 'arb',
          tokenId: 'usdc',
          hiddenBalance: true,
          onRefresh: refresh,
        })
      )
    )
  );
  expect(container.textContent).toContain('****');
  expect(container.textContent).toContain('Main Wallet · Perps');
  await act(async () => click('50%'));
  expect((container.querySelector('input') as HTMLInputElement).value).toBe(
    '6'
  );
  await act(async () => click('max'));
  expect((container.querySelector('input') as HTMLInputElement).value).toBe(
    '12'
  );
  await act(async () => click('review'));
  expect(container.textContent).toContain('12 USDC');
  expect(container.textContent).toContain(
    `Main Wallet · ${ellipsis(account.address)}`
  );
  // Review replaces the input box and requires arming via depositCta before confirm.
  expect(container.querySelector('input')).toBeNull();
  expect(submitPerpsFunding).not.toHaveBeenCalled();
  await act(async () => click('depositCta'));
  expect(submitPerpsFunding).not.toHaveBeenCalled();
});

afterEach(() => {
  if (container.childNodes.length) act(() => root.unmount());
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});

it('can disarm the second confirmation step without submitting', async () => {
  await act(async () => click('×'));
  expect(container.textContent).toContain('depositCta');
  expect(submitPerpsFunding).not.toHaveBeenCalled();
});

it('consumes one explicit confirmation and reports only the matching on-chain receipt', async () => {
  jest.mocked(submitPerpsFunding).mockResolvedValueOnce([hash]);
  mockWallet.getTransactionHistory.mockResolvedValueOnce({
    completeds: [
      { chainId: 42161, txs: [{ hash, isCompleted: true, failed: false }] },
    ],
  });
  await act(async () => {
    click('confirm');
    click('confirm');
  });
  expect(submitPerpsFunding).toHaveBeenCalledTimes(1);
  expect(submitPerpsFunding).toHaveBeenCalledWith(
    mockWallet,
    account,
    expect.objectContaining({ usdc: '12' }),
    expect.objectContaining({ revision: 'r', maxGasWei: '2000000000000000' })
  );
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain('confirmed');
  expect(container.textContent).toContain(hash);
});

it('distinguishes pre-execution failures (no tx sent) from interrupted submissions', async () => {
  jest
    .mocked(submitPerpsFunding)
    .mockRejectedValueOnce(new Error('Pre-execution failed at step 2'));
  await act(async () => click('confirm'));
  expect(container.textContent).toContain('preExecFailed');
  expect(container.textContent).not.toContain('interrupted');
  expect(container.querySelector('input')).not.toBeNull();
});

it('maps batch gas budget overflow to highGas without claiming an interrupted broadcast', async () => {
  jest
    .mocked(submitPerpsFunding)
    .mockRejectedValueOnce(new Error('Batch gas exceeds reviewed budget'));
  await act(async () => click('confirm'));
  expect(container.textContent).toContain('highGas');
  expect(container.textContent).not.toContain('interrupted');
});

it('preserves the submitted hash on interruption and does not replay', async () => {
  jest
    .mocked(submitPerpsFunding)
    .mockRejectedValueOnce(
      new Error(
        'Perps deposit incomplete. Check transaction history before retrying. Submitted: ' +
          hash
      )
    );
  await act(async () => click('confirm'));
  expect(container.textContent).toContain('interrupted');
  expect(container.textContent).toContain(hash);
  expect(container.querySelector('button')).toBeNull();
  expect(submitPerpsFunding).toHaveBeenCalledTimes(1);
});

it('drops pending checks when navigating away', async () => {
  let finish!: () => void;
  jest.mocked(recheckFunding).mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    })
  );
  await act(async () => click('confirm'));
  act(() => root.unmount());
  await act(async () => finish());
  expect(submitPerpsFunding).not.toHaveBeenCalled();
});

it('keeps the deposit pending for a different chain or replacement hash', async () => {
  jest.mocked(submitPerpsFunding).mockResolvedValueOnce([hash]);
  mockWallet.getTransactionHistory.mockResolvedValueOnce({
    completeds: [
      { chainId: 1, txs: [{ hash, isCompleted: true }] },
      { chainId: 42161, txs: [{ hash: 'another', isCompleted: true }] },
    ],
  });
  await act(async () => click('confirm'));
  expect(container.textContent).toContain('submitted');
  expect(refresh).not.toHaveBeenCalled();
});

it('distinguishes an on-chain revert from credit', async () => {
  jest.mocked(submitPerpsFunding).mockResolvedValueOnce([hash]);
  mockWallet.getTransactionHistory.mockResolvedValueOnce({
    completeds: [
      { chainId: 42161, txs: [{ hash, isCompleted: true, failed: true }] },
    ],
  });
  await act(async () => click('confirm'));
  expect(container.textContent).toContain('failed');
  expect(container.textContent).not.toContain('confirmed');
});

it('stops on a replacement in the same group without claiming credit', async () => {
  jest.mocked(submitPerpsFunding).mockResolvedValueOnce([hash]);
  mockWallet.getTransactionHistory.mockResolvedValueOnce({
    completeds: [
      {
        chainId: 42161,
        txs: [
          { hash, isCompleted: false },
          { hash: 'replacement', isCompleted: true },
        ],
      },
    ],
  });
  await act(async () => click('confirm'));
  expect(container.textContent).toContain('interrupted');
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('offers a refresh after an expired queued quote', async () => {
  jest
    .mocked(submitPerpsFunding)
    .mockRejectedValueOnce(new Error('Deposit quote expired'));
  await act(async () => click('confirm'));
  expect(container.textContent).toContain('expired');
  expect(container.textContent).toContain('refresh');
  expect(submitPerpsFunding).toHaveBeenCalledTimes(1);
});

it('does not show arbitrary error data as a submitted hash', async () => {
  jest
    .mocked(submitPerpsFunding)
    .mockRejectedValueOnce(new Error('RPC error: ' + hash));
  await act(async () => click('confirm'));
  expect(container.textContent).not.toContain(hash);
  expect(container.textContent).toContain('interrupted');
});
