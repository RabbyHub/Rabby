import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import {
  getTerminalDisplayPayload,
  saveTerminalDisplayPayload,
} from '@/background/service/terminalSigning/displayPayloadStore';

const mockParseAction = jest.fn();
const mockFetchActionRequiredData = jest.fn();

jest.doMock('@/constant', () => ({ ALIAS_ADDRESS: {} }));
jest.doMock('@/utils/chain', () => {
  const eth = { id: 1, serverId: 'eth', name: 'Ethereum', isTestnet: false };
  const sepolia = {
    id: 11155111,
    serverId: 'sepolia',
    name: 'Sepolia',
    isTestnet: true,
  };
  return {
    findChain: ({ id }: { id?: number } = {}) =>
      id === 11155111 ? sepolia : eth,
    findChainByID: (id: number) => (id === 11155111 ? sepolia : eth),
    getEthChain: () => eth,
  };
});
jest.doMock('@rabby-wallet/rabby-action', () => ({
  parseAction: (...args: unknown[]) => mockParseAction(...args),
  fetchActionRequiredData: (...args: unknown[]) =>
    mockFetchActionRequiredData(...args),
}));

const mockWallet = {
  getTerminalSigningDisplayPayload: jest.fn(),
  requestETHRpc: jest.fn(),
  hasPrivateKeyInWallet: jest.fn(),
  hasAddress: jest.fn(),
  getWhitelist: jest.fn(),
  isWhitelistEnabled: jest.fn(),
  getPendingTxsByNonce: jest.fn(),
  openapi: {
    parseCommon: jest.fn(),
    parseText: jest.fn(),
    preExecTx: jest.fn(),
    parseTx: jest.fn(),
  },
  fakeTestnetOpenapi: {
    parseCommon: jest.fn(),
    parseText: jest.fn(),
    preExecTx: jest.fn(),
    parseTx: jest.fn(),
  },
};

jest.doMock('@/ui/utils/WalletContext', () => ({
  useWallet: () => mockWallet,
}));

const {
  clearResolvedActionTitleCacheForTesting,
  useParsedSigningAction,
  useResolvedActionTitles,
  // eslint-disable-next-line @typescript-eslint/no-var-requires
} = require('@/ui/terminal/pages/Security/Signatures/actions/useParsedSigningAction');

const baseRequest = (
  overrides: Partial<TerminalSigningRequestView> = {}
): TerminalSigningRequestView => ({
  requestId: 'req-base',
  stepId: 'step-1',
  origin: 'https://app.aave.com',
  scope: 'external',
  operation: 'eth_sendTransaction',
  signingKind: 'eth_sendTransaction',
  action: 'eth_sendTransaction',
  accountRef: '0x341a1fbd51825e5a107db54ccb3166deba145479',
  chainId: 1,
  signerKind: 'software',
  summary: { title: 'Send transaction', description: '0x0 wei' },
  policyVersion: 1,
  allowlistMatch: 'unmatched',
  status: 'awaitingApproval',
  revision: 1,
  riskLevel: 'medium',
  policyDecision: 'review',
  policyReasons: ['verifyIntent'],
  aiReview: { status: 'placeholder', redacted: true },
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
  executionMode: 'live',
  ...overrides,
});

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function mountHook(request: TerminalSigningRequestView) {
  let latest: any;
  function Probe({ req }: { req: TerminalSigningRequestView }) {
    latest = useParsedSigningAction(req);
    return null;
  }
  act(() => {
    root.render(<Probe req={request} />);
  });
  return {
    get state() {
      return latest;
    },
    rerender(next: TerminalSigningRequestView) {
      act(() => {
        root.render(<Probe req={next} />);
      });
    },
  };
}

describe('displayPayloadStore', () => {
  test('saves, reads and evicts oldest entry past 200 items', () => {
    saveTerminalDisplayPayload('evict-0', {
      kind: 'personal_sign',
      message: '0x00',
    });
    for (let i = 1; i <= 205; i += 1) {
      saveTerminalDisplayPayload(`evict-${i}`, {
        kind: 'personal_sign',
        message: `0x${i.toString(16).padStart(2, '0')}`,
      });
    }
    expect(getTerminalDisplayPayload('evict-0')).toBeUndefined();
    expect(getTerminalDisplayPayload('evict-205')).toEqual({
      kind: 'personal_sign',
      message: '0xcd',
    });
  });
});

describe('useParsedSigningAction', () => {
  test('passes parseTxRes.contract_call to fetchActionRequiredData and caches by requestId', async () => {
    const contractCall = {
      contract: {
        id: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
        protocol: { name: 'Aave V3', logo_url: 'https://aave.com/logo.png' },
      },
      func: 'supplyWithPermit',
    };
    const actionItem = {
      type: 'common',
      data: { title: 'Supply Token', desc: 'Supply Token' },
    };
    mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
      kind: 'eth_sendTransaction',
      tx: {
        from: '0x341a1fbd51825e5a107db54ccb3166deba145479',
        to: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
        value: '0x0',
        data: '0x02c205f0',
      },
    });
    mockWallet.openapi.preExecTx.mockResolvedValue({
      balance_change: {
        success: true,
        send_token_list: [],
        receive_token_list: [],
      },
      pre_exec_version: 'v2',
      gas: { gas_used: 120000 },
    });
    mockWallet.openapi.parseTx.mockResolvedValue({
      action: actionItem,
      contract_call: contractCall,
    });
    mockParseAction.mockReturnValue({
      common: { title: 'Supply Token', desc: 'Supply Token' },
    });
    mockFetchActionRequiredData.mockResolvedValue({
      id: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
      protocol: { name: 'Aave V3' },
    });

    const req = baseRequest({ requestId: 'tx-supply-1' });
    const probe = mountHook(req);
    await flush();

    expect(probe.state.status).toBe('transaction');
    expect(mockWallet.openapi.preExecTx).toHaveBeenCalledTimes(1);
    expect(mockFetchActionRequiredData).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'transaction',
        contractCall,
      })
    );
    expect(probe.state.actions[0].requireData).toEqual({
      id: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
      protocol: { name: 'Aave V3' },
    });

    // Re-mounting the same requestId hits the in-memory cache without re-fetching.
    probe.rerender({ ...req });
    await flush();
    expect(mockWallet.openapi.parseTx).toHaveBeenCalledTimes(1);
  });

  test('skips preExecTx for already-settled historical transactions', async () => {
    mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
      kind: 'eth_sendTransaction',
      tx: {
        from: '0x341a1fbd51825e5a107db54ccb3166deba145479',
        to: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
        value: '0x0',
        data: '0x69328dec',
      },
    });
    mockWallet.openapi.parseTx.mockResolvedValue({
      action: { type: 'common', data: { title: 'Withdraw' } },
      contract_call: { contract: { id: '0x8787' } },
    });
    mockParseAction.mockReturnValue({ common: { title: 'Withdraw' } });
    mockFetchActionRequiredData.mockResolvedValue({ id: '0x8787' });

    const probe = mountHook(
      baseRequest({
        requestId: 'tx-settled-1',
        status: 'signed',
        settledAt: 1700000050000,
      })
    );
    await flush();

    expect(probe.state.status).toBe('transaction');
    expect(mockWallet.openapi.preExecTx).not.toHaveBeenCalled();
    expect(mockWallet.openapi.parseTx).toHaveBeenCalledTimes(1);
    expect(probe.state.balanceChange).toBeNull();
  });

  test('normalizes EIP-712 typed data and supports multi_actions', async () => {
    const typedData = {
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ],
        Permit: [
          { name: 'owner', type: 'address' },
          { name: 'value', type: 'uint256' },
        ],
      },
      primaryType: 'Permit',
      domain: { name: 'USD Coin', chainId: 1 },
      message: {
        owner: '0x341a1fbd51825e5a107db54ccb3166deba145479',
        value: '1000000',
      },
    };
    mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
      kind: 'eth_signTypedData_v4',
      typedDataJson: JSON.stringify(typedData),
    });
    mockWallet.openapi.parseCommon.mockResolvedValue({
      action: {
        type: 'multi_actions',
        data: [{ type: 'permit', data: {} }],
      },
    });
    mockParseAction.mockReturnValue({
      chainId: '1',
      permit: { spender: '0x1' },
    });
    mockFetchActionRequiredData.mockResolvedValue({ hasInteraction: true });

    const probe = mountHook(
      baseRequest({
        requestId: 'typed-permit-1',
        operation: 'eth_signTypedData_v4',
        signingKind: 'eth_signTypedData_v4',
      })
    );
    await flush();

    expect(probe.state.status).toBe('typed_data');
    expect(mockWallet.openapi.parseCommon).toHaveBeenCalledTimes(1);
    expect(probe.state.actions).toHaveLength(1);
    expect(probe.state.actions[0].requireData).toEqual({
      hasInteraction: true,
    });
  });

  test('parses personal_sign text actions and falls back gracefully on parseText error', async () => {
    mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
      kind: 'personal_sign',
      message: 'Sign in to Rabby',
    });
    mockWallet.openapi.parseText.mockRejectedValue(new Error('offline'));

    const probe = mountHook(
      baseRequest({
        requestId: 'text-offline-1',
        operation: 'personal_sign',
        signingKind: 'personal_sign',
      })
    );
    await flush();

    expect(probe.state).toEqual({
      status: 'text',
      data: null,
      requireData: null,
      message: 'Sign in to Rabby',
      chainId: 1,
    });
  });

  test('gives the API hex numbers and keeps the data it cannot read', async () => {
    const payload = {
      kind: 'eth_sendTransaction',
      tx: { from: '0x1', to: '0x2', value: '0x0', data: '0x', nonce: '27' },
    };
    mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue(payload);
    mockWallet.openapi.parseTx.mockRejectedValue(new Error('offline'));

    const probe = mountHook(
      baseRequest({
        requestId: 'tx-unread',
        status: 'signed',
        settledAt: 1700000050000,
      })
    );
    await flush();

    expect(mockWallet.openapi.parseTx.mock.calls[0][0].tx.nonce).toBe('0x1b');
    expect(probe.state).toEqual({ status: 'fallback', payload });
  });

  test('falls back cleanly when display payload is missing or APIs fail', async () => {
    const payload = {
      kind: 'eth_signTypedData_v4',
      typedDataJson: '{not-json',
    };
    mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue(payload);

    const probe = mountHook(
      baseRequest({
        requestId: 'typed-bad-json',
        operation: 'eth_signTypedData_v4',
        signingKind: 'eth_signTypedData_v4',
      })
    );
    await flush();

    expect(probe.state).toEqual({ status: 'fallback', payload });
  });

  test('useResolvedActionTitles enriches generic Send transaction rows via parseTx without preExecTx and skips rows with actionLabel', async () => {
    clearResolvedActionTitleCacheForTesting();

    mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
      kind: 'eth_sendTransaction',
      tx: {
        from: '0x341a1fbd51825e5a107db54ccb3166deba145479',
        to: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
        value: '0x0',
        data: '0x12345678',
      },
    });
    mockWallet.openapi.parseTx.mockResolvedValue({
      action: { type: 'cross_token', data: {} },
    });
    mockParseAction.mockReturnValue({
      crossToken: { payToken: {} },
    });

    let latestTitles: Record<string, string> = {};
    const list = [
      baseRequest({ requestId: 'generic-bridge-1' }),
      baseRequest({
        requestId: 'labeled-gas-1',
        actionLabel: 'Bridge to Gas Account',
      }),
    ];
    const Probe = () => {
      latestTitles = useResolvedActionTitles(list);
      return null;
    };
    await act(async () => {
      root.render(<Probe />);
    });
    await flush();

    expect(mockWallet.openapi.preExecTx).not.toHaveBeenCalled();
    expect(mockWallet.openapi.parseTx).toHaveBeenCalledTimes(1);
    expect(latestTitles['generic-bridge-1']).toBe('Bridge Token');
    expect(latestTitles['labeled-gas-1']).toBeUndefined();
  });
});
