import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { CancelledError } from 'ahooks';
import { ignoreCancelledError } from '@/ui/utils/cancelledRequest';
import AddChain from '@/ui/views/Approval/components/AddChain/AddChain';
import { useGasAccountTxsCheck } from '@/ui/views/GasAccount/hooks/checkTxs';

// Since ahooks 3.10 a dropped `runAsync` (unmount, superseded, debounced away)
// rejects with CancelledError instead of never settling. These run the real
// ahooks against production callers.

const mockWallet = {
  addCustomTestnetFromApproval: jest.fn(),
  openapi: { checkGasAccountTxs: jest.fn() },
};
const mockResolveApproval = jest.fn();
const mockRejectApproval = jest.fn();
const mockForm = {
  setFieldsValue: jest.fn(),
  getFieldsValue: jest.fn(() => ({ id: 1 })),
  validateFields: jest.fn(() => Promise.resolve()),
  setFields: jest.fn(),
};
let mockGasAccountSign: { sig?: string; accountId?: string } = {};
// What the last clicked button's onClick returned.
let lastClick: unknown;

// AddChain imports `ui/utils`, checkTxs `@/ui/utils`: the same module.
jest.mock('@/ui/utils', () => ({
  bindApproval: (id: string, component: string) => ({ id, component }),
  useApproval: () => [jest.fn(), mockResolveApproval, mockRejectApproval],
  useWallet: () => mockWallet,
}));
jest.mock('antd', () => {
  const ReactModule = jest.requireActual('react');
  return {
    Button: ({ children, onClick }: any) =>
      ReactModule.createElement(
        'button',
        { onClick: (e: unknown) => (lastClick = onClick?.(e)) },
        children
      ),
  };
});
jest.mock('antd/es/form/Form', () => ({ useForm: () => [mockForm] }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/ui/views/CustomTestnet/components/CustomTestnetForm', () => ({
  CustomTestnetForm: () => null,
}));
jest.mock('@/ui/views/GasAccount/hooks/index', () => ({
  useGasAccountSign: () => mockGasAccountSign,
}));
jest.mock(
  '@/ui/views/Approval/components/FooterBar/gasAccountDecision',
  () => ({
    getGasAccountDecision: () => ({}),
  })
);
jest.mock('@/constant', () => ({ KEYRING_CLASS: { WALLETCONNECT: 'wc' } }));

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

/** Settles a promise into a value the test can assert on synchronously. */
const outcome = (promise: unknown) =>
  (promise as Promise<unknown>).then(
    (value) => ({ status: 'fulfilled' as const, value }),
    (reason) => ({ status: 'rejected' as const, reason })
  );

let root: Root;
let container: HTMLDivElement;

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  lastClick = undefined;
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
  delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
});

describe('ignoreCancelledError', () => {
  it('swallows a CancelledError', async () => {
    await expect(
      Promise.reject(new CancelledError()).catch(ignoreCancelledError)
    ).resolves.toBeUndefined();
  });

  it('rethrows any other error unchanged', async () => {
    const error = new Error('service down');
    await expect(
      Promise.reject(error).catch(ignoreCancelledError)
    ).rejects.toBe(error);
  });
});

describe('AddChain approval submit', () => {
  const params = {
    data: [
      {
        chainId: '0x1',
        chainName: 'Test',
        rpcUrls: ['https://rpc.example'],
        nativeCurrency: { name: 'Test', symbol: 'TST', decimals: 18 },
        blockExplorerUrls: [],
      },
    ],
    session: { origin: 'https://dapp.example', icon: '', name: 'Dapp' },
  };

  const mount = () =>
    act(() => {
      root.render(
        React.createElement(AddChain, {
          params: params as any,
          approvalId: 'approval-1',
        })
      );
    });

  // Boxed: an async function returning the promise would wait for it.
  const clickAdd = async () => {
    const add = Array.from(container.querySelectorAll('button')).find(
      (el) => el.textContent === 'global.addButton'
    )!;
    act(() => add.click());
    const settled = outcome(lastClick);
    await flush();
    return { settled };
  };

  it('stays silent and leaves the approval alone when it unmounts mid-request', async () => {
    const request = deferred<object>();
    mockWallet.addCustomTestnetFromApproval.mockReturnValue(request.promise);
    mount();

    const click = await clickAdd();
    expect(mockWallet.addCustomTestnetFromApproval).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    request.resolve({});
    await flush();

    expect(await click.settled).toEqual({
      status: 'fulfilled',
      value: undefined,
    });
    expect(mockResolveApproval).not.toHaveBeenCalled();
    expect(mockRejectApproval).not.toHaveBeenCalled();
  });

  it('resolves the approval once when a second click supersedes the first', async () => {
    const first = deferred<object>();
    const second = deferred<object>();
    mockWallet.addCustomTestnetFromApproval
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    mount();

    const firstClick = await clickAdd();
    const secondClick = await clickAdd();
    expect(mockWallet.addCustomTestnetFromApproval).toHaveBeenCalledTimes(2);

    first.resolve({});
    await flush();
    expect(await firstClick.settled).toEqual({
      status: 'fulfilled',
      value: undefined,
    });
    expect(mockResolveApproval).not.toHaveBeenCalled();

    second.resolve({});
    await flush();
    expect(await secondClick.settled).toEqual({
      status: 'fulfilled',
      value: undefined,
    });
    expect(mockResolveApproval).toHaveBeenCalledTimes(1);
  });

  it('shows an RPC error in the form and leaves the approval pending', async () => {
    mockWallet.addCustomTestnetFromApproval.mockResolvedValue({
      error: { key: 'rpcUrl', message: 'RPC unreachable' },
    });
    mount();

    const click = await clickAdd();

    expect(await click.settled).toEqual({
      status: 'fulfilled',
      value: undefined,
    });
    expect(mockForm.setFields).toHaveBeenCalledWith([
      { name: 'rpcUrl', errors: ['RPC unreachable'] },
    ]);
    expect(mockResolveApproval).not.toHaveBeenCalled();
    expect(mockRejectApproval).not.toHaveBeenCalled();
  });

  it('still rejects on a real failure and never resolves the approval', async () => {
    const error = new Error('wallet unavailable');
    mockWallet.addCustomTestnetFromApproval.mockRejectedValue(error);
    mount();

    const click = await clickAdd();

    expect(await click.settled).toEqual({ status: 'rejected', reason: error });
    expect(mockResolveApproval).not.toHaveBeenCalled();
  });
});

describe('useGasAccountTxsCheck refresh', () => {
  const account = { address: '0xabc', type: 'HD Key Tree' } as any;
  let api: ReturnType<typeof useGasAccountTxsCheck> | undefined;

  const Harness = ({ txs }: { txs: any[] }) => {
    api = useGasAccountTxsCheck({
      isReady: true,
      txs,
      noCustomRPC: true,
      isSupportedAddr: true,
      currentAccount: account,
    });
    return null;
  };

  const render = (txs: any[]) =>
    act(() => {
      root.render(React.createElement(Harness, { txs }));
    });

  beforeEach(() => {
    jest.useFakeTimers();
    api = undefined;
    mockGasAccountSign = { sig: 'sig', accountId: '0xabc' };
  });

  it('settles a refresh that a dependency change debounces away', async () => {
    mockWallet.openapi.checkGasAccountTxs.mockResolvedValue({
      is_gas_account: true,
    });
    render([{ nonce: '0x1' }]);
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await flush();
    mockWallet.openapi.checkGasAccountTxs.mockClear();

    // A caller asks for a refresh, then the nonce bumps inside the 300ms
    // debounce window and refreshDeps replaces the pending call.
    const refresh = outcome(api!.gasAccountCostFn());
    render([{ nonce: '0x2' }]);
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await flush();

    expect(await refresh).toEqual({ status: 'fulfilled', value: undefined });
    expect(mockWallet.openapi.checkGasAccountTxs).toHaveBeenCalledTimes(1);
    expect(
      mockWallet.openapi.checkGasAccountTxs.mock.calls[0][0].tx_list
    ).toEqual([{ nonce: '0x2' }]);
  });

  it('still rejects when the service fails', async () => {
    const error = new Error('gas account api down');
    mockWallet.openapi.checkGasAccountTxs.mockResolvedValue({});
    render([{ nonce: '0x1' }]);
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await flush();

    mockWallet.openapi.checkGasAccountTxs.mockRejectedValueOnce(error);
    const refresh = outcome(api!.gasAccountCostFn());
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await flush();

    expect(await refresh).toEqual({ status: 'rejected', reason: error });
  });
});
