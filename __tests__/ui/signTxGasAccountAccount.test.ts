import { readFileSync } from 'fs';
import { resolve } from 'path';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { KEYRING_CLASS } from '@/constant';

const mockCheckGasAccountTxs = jest.fn();
let mockGasAccountSign: { sig?: string; accountId?: string } = {};
jest.mock('@/ui/utils', () => ({
  useWallet: () => ({
    openapi: { checkGasAccountTxs: mockCheckGasAccountTxs },
  }),
}));
jest.mock('@/ui/views/GasAccount/hooks', () => ({
  useGasAccountSign: () => mockGasAccountSign,
}));
jest.mock('@/ui/hooks/useMiniApprovalDirectSign', () => ({
  supportedDirectSign: () => false,
}));

import { useGasAccountTxsCheck } from '@/ui/views/GasAccount/hooks/checkTxs';

type HookResult = ReturnType<typeof useGasAccountTxsCheck>;

describe('useGasAccountTxsCheck account', () => {
  let container: HTMLDivElement;
  let root: Root;
  let result: HookResult;
  const signer = {
    address: '0x1111111111111111111111111111111111111111',
    type: KEYRING_CLASS.PRIVATE_KEY,
    brandName: KEYRING_CLASS.PRIVATE_KEY,
  };
  const Probe = (props: Parameters<typeof useGasAccountTxsCheck>[0]) => {
    result = useGasAccountTxsCheck(props);
    return null;
  };
  const render = () =>
    act(() =>
      root.render(
        React.createElement(Probe, {
          isReady: true,
          txs: [],
          noCustomRPC: true,
          isSupportedAddr: true,
          currentAccount: signer,
        })
      )
    );

  beforeEach(() => {
    jest.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockGasAccountSign = {};
    mockCheckGasAccountTxs.mockReset().mockResolvedValue({
      balance_is_enough: true,
      chain_not_support: false,
      is_gas_account: true,
    });
    container = document.createElement('div');
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    jest.useRealTimers();
  });

  it('checks the gas account of the account it is given when not logged in', async () => {
    render();
    expect(result.gasAccountAddress).toBe(signer.address);
    await act(async () => {
      jest.advanceTimersByTime(300);
      await Promise.resolve();
    });
    expect(mockCheckGasAccountTxs).toHaveBeenCalledWith({
      sig: '',
      account_id: signer.address,
      tx_list: [],
    });
    expect(result.canUseGasAccount).toBe(true);
  });

  it('prefers the logged-in gas account', () => {
    mockGasAccountSign = { sig: 'sig', accountId: '0xgas' };
    render();
    expect(result.gasAccountAddress).toBe('0xgas');
  });
});

// RABBY-40P / RABBY-3Z4: SignTx passed the store's current account, which is
// null until the UI store loads, and crashed reading its address and type.
describe('SignTx gas account check', () => {
  const source = readFileSync(
    resolve(__dirname, '../../src/ui/views/Approval/components/SignTx.tsx'),
    'utf8'
  );

  it('uses the signing account, not the store account', () => {
    expect(source).not.toContain('s.account.currentAccount');
    const call = source.slice(
      source.indexOf('useGasAccountTxsCheck({'),
      source.indexOf('});', source.indexOf('useGasAccountTxsCheck({'))
    );
    expect(call).toMatch(/^\s*currentAccount,\s*$/m);
    expect(source).toContain(
      'const currentAccount = params.isGnosis ? params.account! : $account;'
    );
  });
});
