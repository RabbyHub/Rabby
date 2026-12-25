import { CHAINS_ENUM } from '@/constant';
import type { SignTextHistoryItem } from '@/background/service/signTextHistory';
import type { TransactionGroup } from '@/background/service/transactionHistory';
import type { TerminalDisplayPayload } from '@/background/service/terminalSigning/displayPayloadStore';
import {
  findPopupSignedEntry,
  mergeTerminalAndPopupRequests,
  POPUP_HISTORY_ID_PREFIX,
} from '@/background/service/terminalSigning/popupHistoryAdapter';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning/types';

const ACCOUNT = '0x1111111111111111111111111111111111111111';
const SPENDER = '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2';
const ORIGIN = 'https://app.aave.com';

const PERMIT_JSON = JSON.stringify({
  types: {
    EIP712Domain: [{ name: 'name', type: 'string' }],
    Permit: [{ name: 'spender', type: 'address' }],
  },
  primaryType: 'Permit',
  domain: { name: 'USD Coin', chainId: 10 },
  message: { spender: SPENDER },
});

function makeTerminalView(
  overrides: Partial<TerminalSigningRequestView> = {}
): TerminalSigningRequestView {
  return {
    origin: ORIGIN,
    scope: 'external',
    operation: 'personal_sign',
    accountRef: ACCOUNT,
    chainId: 1,
    signerKind: 'software',
    summary: { title: 'Sign message', description: 'Hello' },
    signingKind: 'personal_sign',
    policyVersion: 1,
    allowlistMatch: 'not_applicable',
    requestId: 'term-req-1',
    stepId: 'step-1',
    status: 'signed',
    revision: 1,
    riskLevel: 'low',
    policyDecision: 'review',
    policyReasons: [],
    aiReview: { status: 'placeholder', redacted: true },
    createdAt: 100_000,
    updatedAt: 101_000,
    settledAt: 101_000,
    executionMode: 'live',
    ...overrides,
  };
}

describe('terminalSigning popupHistoryAdapter', () => {
  it('merges popup personal_sign, eth_signTypedData_v4, and eth_sendTransaction as read-only signed views with displayPayloads', () => {
    const signTextHistory: Record<string, SignTextHistoryItem[]> = {
      [ACCOUNT]: [
        {
          site: {
            origin: ORIGIN,
            name: 'Aave',
            icon: '',
            chain: CHAINS_ENUM.ETH,
            isSigned: true,
            isTop: false,
            isConnected: true,
          },
          createAt: 200_000,
          text: 'Sign in to Aave',
          type: 'personalSign',
        },
        {
          site: {
            origin: ORIGIN,
            name: 'Aave',
            icon: '',
            chain: CHAINS_ENUM.ETH,
            isSigned: true,
            isTop: false,
            isConnected: true,
          },
          createAt: 210_000,
          text: PERMIT_JSON,
          type: 'ethSignTypedDataV4',
        },
      ],
    };

    const transactions: Record<string, Record<string, TransactionGroup>> = {
      [ACCOUNT]: {
        '1-7': {
          chainId: 1,
          nonce: 7,
          isPending: false,
          isFailed: false,
          createdAt: 220_000,
          completedAt: 225_000,
          txs: [
            {
              rawTx: {
                from: ACCOUNT,
                to: SPENDER,
                value: '0x0',
                data: '0x69328dec',
                nonce: '0x7',
                gas: '0x5208',
                chainId: 1,
              },
              createdAt: 220_000,
              completedAt: 225_000,
              isCompleted: true,
              failed: false,
              hash: '0x' + 'aa'.repeat(32),
              site: {
                origin: ORIGIN,
                name: 'Aave',
                icon: '',
                chain: CHAINS_ENUM.ETH,
                isSigned: true,
                isTop: false,
                isConnected: true,
              },
            },
            // Submit-failed entry should be skipped
            {
              rawTx: {
                from: ACCOUNT,
                to: SPENDER,
                value: '0x0',
                data: '0xdead',
                nonce: '0x7',
                chainId: 1,
              },
              createdAt: 219_000,
              isCompleted: false,
              failed: true,
              isSubmitFailed: true,
            },
          ],
        },
      },
    };

    const sources = {
      terminalRequests: [],
      getTerminalDisplayPayload: () => undefined,
      signTextHistory,
      transactions,
      resolveChainId: (chain?: string) => (chain === CHAINS_ENUM.ETH ? 1 : 1),
    };

    const merged = mergeTerminalAndPopupRequests(sources);
    expect(merged).toHaveLength(3);

    for (const view of merged) {
      expect(view.requestId.startsWith(POPUP_HISTORY_ID_PREFIX)).toBe(true);
      expect(view.status).toBe('signed');
      expect(view.settledAt).toBeGreaterThan(0);
      expect(view.activeApproval).toBeUndefined();
    }

    const personal = merged.find((v) => v.signingKind === 'personal_sign')!;
    expect(personal.summary.title).toBe('Sign message');
    expect(personal.chainId).toBe(1);
    expect(
      findPopupSignedEntry(personal.requestId, sources)?.displayPayload
    ).toEqual({
      kind: 'personal_sign',
      message: 'Sign in to Aave',
    });

    const typed = merged.find((v) => v.signingKind === 'eth_signTypedData_v4')!;
    expect(typed.summary.title).toBe('Sign Permit');
    expect(typed.summary.description).toBe('USD Coin');
    // Prefers domain.chainId (10) over site.chain (1)
    expect(typed.chainId).toBe(10);
    expect(
      findPopupSignedEntry(typed.requestId, sources)?.displayPayload
    ).toEqual({
      kind: 'eth_signTypedData_v4',
      typedDataJson: PERMIT_JSON,
    });

    const tx = merged.find((v) => v.signingKind === 'eth_sendTransaction')!;
    expect(tx.summary.title).toBe('Send transaction');
    expect(tx.chainId).toBe(1);
    expect(findPopupSignedEntry(tx.requestId, sources)?.displayPayload).toEqual(
      {
        kind: 'eth_sendTransaction',
        tx: {
          from: ACCOUNT,
          to: SPENDER,
          value: '0x0',
          data: '0x69328dec',
          nonce: '0x7',
          gas: '0x5208',
        },
      }
    );
  });

  it('deduplicates records already signed in Secure Terminal while keeping distinct popup signatures', () => {
    const terminalPayloads = new Map<string, TerminalDisplayPayload>([
      ['term-text', { kind: 'personal_sign', message: 'Signed via terminal' }],
      [
        'term-tx',
        {
          kind: 'eth_sendTransaction',
          tx: {
            from: ACCOUNT,
            to: SPENDER,
            value: '0x0',
            data: '0x1234',
          },
        },
      ],
    ]);

    const terminalRequests: TerminalSigningRequestView[] = [
      makeTerminalView({
        requestId: 'term-text',
        signingKind: 'personal_sign',
        settledAt: 500_000,
      }),
      makeTerminalView({
        requestId: 'term-tx',
        signingKind: 'eth_sendTransaction',
        operation: 'eth_sendTransaction',
        summary: { title: 'Send transaction' },
        settledAt: 600_000,
      }),
    ];

    const site = {
      origin: ORIGIN,
      name: 'Aave',
      icon: '',
      chain: CHAINS_ENUM.ETH,
      isSigned: true,
      isTop: false,
      isConnected: true,
    };

    const merged = mergeTerminalAndPopupRequests({
      terminalRequests,
      getTerminalDisplayPayload: (id) => terminalPayloads.get(id),
      signTextHistory: {
        [ACCOUNT]: [
          // Duplicate of term-text (same message, 1s later) -> skipped
          {
            site,
            createAt: 501_000,
            text: 'Signed via terminal',
            type: 'personalSign',
          },
          // Distinct message signed in popup -> kept
          {
            site,
            createAt: 502_000,
            text: 'Signed via popup directly',
            type: 'personalSign',
          },
        ],
      },
      transactions: {
        [ACCOUNT]: {
          '1-10': {
            chainId: 1,
            nonce: 10,
            isPending: false,
            isFailed: false,
            createdAt: 600_500,
            txs: [
              // Duplicate of term-tx (same to/value/data, 0.5s later) -> skipped
              {
                rawTx: {
                  from: ACCOUNT,
                  to: SPENDER,
                  value: '0x0',
                  data: '0x1234',
                  nonce: '0xa',
                  chainId: 1,
                },
                createdAt: 600_500,
                isCompleted: true,
                failed: false,
                hash: '0x' + 'bb'.repeat(32),
                site,
              },
            ],
          },
          '1-11': {
            chainId: 1,
            nonce: 11,
            isPending: false,
            isFailed: false,
            createdAt: 650_000,
            txs: [
              // Distinct tx signed in popup -> kept
              {
                rawTx: {
                  from: ACCOUNT,
                  to: SPENDER,
                  value: '0x1',
                  data: '0x5678',
                  nonce: '0xb',
                  chainId: 1,
                },
                createdAt: 650_000,
                isCompleted: true,
                failed: false,
                hash: '0x' + 'cc'.repeat(32),
                site,
              },
            ],
          },
        },
      },
    });

    // 2 terminal + 2 distinct popup = 4 total (no duplicates)
    expect(merged).toHaveLength(4);
    expect(merged.filter((r) => r.requestId.startsWith('term-'))).toHaveLength(
      2
    );
    expect(
      merged.filter((r) => r.requestId.startsWith(POPUP_HISTORY_ID_PREFIX))
    ).toHaveLength(2);
  });

  it('deduplicates internal rabby://terminal/* records against https://rabby.io popup history entries', () => {
    const terminalPayloads = new Map<string, TerminalDisplayPayload>([
      [
        'term-gas-tx',
        {
          kind: 'eth_sendTransaction',
          tx: {
            from: ACCOUNT,
            to: SPENDER,
            // Wire quote value may be decimal while SubmittedRawTx stores canonical hex
            value: '1000000000000000',
            data: '0x095ea7b3',
          },
        },
      ],
      [
        'term-gas-login',
        {
          kind: 'personal_sign',
          message: 'Gas Account login',
        },
      ],
    ]);

    const merged = mergeTerminalAndPopupRequests({
      terminalRequests: [
        makeTerminalView({
          requestId: 'term-gas-tx',
          origin: 'rabby://terminal/gas-account',
          scope: 'internal',
          signingKind: 'eth_sendTransaction',
          operation: 'eth_sendTransaction',
          summary: { title: 'Send transaction' },
          settledAt: 700_000,
        }),
        makeTerminalView({
          requestId: 'term-gas-login',
          origin: 'rabby://terminal/gas-account',
          scope: 'internal',
          signingKind: 'personal_sign',
          settledAt: 705_000,
        }),
      ],
      getTerminalDisplayPayload: (id) => terminalPayloads.get(id),
      signTextHistory: {
        [ACCOUNT]: [
          {
            site: {
              origin: 'https://rabby.io',
              name: 'Rabby Wallet',
              icon: '',
              chain: CHAINS_ENUM.ETH,
              isSigned: false,
              isTop: false,
              isConnected: true,
            },
            createAt: 705_500,
            text: 'Gas Account login',
            type: 'personalSign',
          },
        ],
      },
      transactions: {
        [ACCOUNT]: {
          '1-20': {
            chainId: 1,
            nonce: 20,
            isPending: false,
            isFailed: false,
            createdAt: 700_400,
            txs: [
              {
                rawTx: {
                  from: ACCOUNT,
                  to: SPENDER,
                  value: '0x38d7ea4c68000',
                  data: '0x095ea7b3',
                  nonce: '0x14',
                  chainId: 1,
                },
                createdAt: 700_400,
                isCompleted: true,
                failed: false,
                hash: '0x' + 'dd'.repeat(32),
              },
            ],
          },
        },
      },
    });

    expect(merged).toHaveLength(2);
    expect(merged.map((r) => r.requestId)).toEqual([
      'term-gas-tx',
      'term-gas-login',
    ]);
  });

  it('deduplicates internal rabby://terminal/* records against chrome-extension:// popup history and normalizes standalone extension entries', () => {
    const extSite = {
      origin: 'chrome-extension://acmacodkjbdgmoleebolmdjonilkdbch',
      name: 'Rabby Wallet',
      icon: '',
      chain: CHAINS_ENUM.ETH,
      isSigned: false,
      isTop: false,
      isConnected: true,
    };

    const terminalPayloads = new Map<string, TerminalDisplayPayload>([
      [
        'term-gas-tx-ext',
        {
          kind: 'eth_sendTransaction',
          tx: {
            from: ACCOUNT,
            to: SPENDER,
            value: '0',
            data: '0x095ea7b3',
          },
        },
      ],
    ]);

    const merged = mergeTerminalAndPopupRequests({
      terminalRequests: [
        makeTerminalView({
          requestId: 'term-gas-tx-ext',
          origin: 'rabby://terminal/gas-account',
          scope: 'internal',
          signingKind: 'eth_sendTransaction',
          operation: 'eth_sendTransaction',
          summary: { title: 'Send transaction' },
          settledAt: 800_000,
        }),
      ],
      getTerminalDisplayPayload: (id) => terminalPayloads.get(id),
      transactions: {
        [ACCOUNT]: {
          '1-30': {
            chainId: 1,
            nonce: 30,
            isPending: false,
            isFailed: false,
            createdAt: 800_200,
            txs: [
              // Duplicate of term-gas-tx-ext recorded with chrome-extension:// origin -> skipped
              {
                rawTx: {
                  from: ACCOUNT,
                  to: SPENDER,
                  value: '0x0',
                  data: '0x095ea7b3',
                  nonce: '0x1e',
                  chainId: 1,
                },
                createdAt: 800_200,
                isCompleted: true,
                failed: false,
                hash: '0x' + 'ee'.repeat(32),
                site: extSite,
              },
            ],
          },
          '1-31': {
            chainId: 1,
            nonce: 31,
            isPending: false,
            isFailed: false,
            createdAt: 900_000,
            txs: [
              // Standalone popup internal tx -> kept as internal https://rabby.io (not raw chrome-extension:// id)
              {
                rawTx: {
                  from: ACCOUNT,
                  to: SPENDER,
                  value: '0x1',
                  data: '0x',
                  nonce: '0x1f',
                  chainId: 1,
                },
                createdAt: 900_000,
                isCompleted: true,
                failed: false,
                hash: '0x' + 'ff'.repeat(32),
                site: extSite,
              },
            ],
          },
        },
      },
    });

    expect(merged).toHaveLength(2);
    expect(merged[0].requestId).toBe('term-gas-tx-ext');
    expect(merged[1].requestId.startsWith(POPUP_HISTORY_ID_PREFIX)).toBe(true);
    expect(merged[1].origin).toBe('https://rabby.io');
    expect(merged[1].scope).toBe('internal');
    expect(merged[1].summary.title).toBe('Send Token');
  });

  it('derives semantic popup transaction titles from actionData and offline calldata selectors', () => {
    const approveData =
      '0x095ea7b3' + '0'.repeat(24) + SPENDER.slice(2) + '0'.repeat(63) + '5';
    const revokeData =
      '0x095ea7b3' + '0'.repeat(24) + SPENDER.slice(2) + '0'.repeat(64);
    const merged = mergeTerminalAndPopupRequests({
      terminalRequests: [],
      getTerminalDisplayPayload: () => undefined,
      transactions: {
        [ACCOUNT]: {
          '1-40': {
            chainId: 1,
            nonce: 40,
            isPending: false,
            isFailed: false,
            createdAt: 1_000_000,
            action: { actionData: { crossToken: { payToken: {} } } } as any,
            txs: [
              {
                rawTx: {
                  from: ACCOUNT,
                  to: SPENDER,
                  value: '0x0',
                  data: '0xdeadbeef',
                  nonce: '0x28',
                  chainId: 1,
                },
                createdAt: 1_000_000,
                isCompleted: true,
                failed: false,
                hash: '0x' + '11'.repeat(32),
              },
            ],
          },
          '1-41': {
            chainId: 1,
            nonce: 41,
            isPending: false,
            isFailed: false,
            createdAt: 1_001_000,
            txs: [
              {
                rawTx: {
                  from: ACCOUNT,
                  to: SPENDER,
                  value: '0x0',
                  data: approveData,
                  nonce: '0x29',
                  chainId: 1,
                },
                createdAt: 1_001_000,
                isCompleted: true,
                failed: false,
                hash: '0x' + '22'.repeat(32),
              },
            ],
          },
          '1-42': {
            chainId: 1,
            nonce: 42,
            isPending: false,
            isFailed: false,
            createdAt: 1_002_000,
            txs: [
              {
                rawTx: {
                  from: ACCOUNT,
                  to: SPENDER,
                  value: '0x0',
                  data: revokeData,
                  nonce: '0x2a',
                  chainId: 1,
                },
                createdAt: 1_002_000,
                isCompleted: true,
                failed: false,
                hash: '0x' + '33'.repeat(32),
              },
            ],
          },
        },
      },
    });

    expect(merged.map((r) => r.summary.title)).toEqual([
      'Bridge Token',
      'Token Approval',
      'Revoke Token Approval',
    ]);
  });

  it('maps and deduplicates popup eth_signTypedData V1 and V3 entries', () => {
    const v1Json = JSON.stringify([
      { type: 'string', name: 'Message', value: 'Hello V1' },
    ]);
    const v3Json = JSON.stringify({
      primaryType: 'Mail',
      domain: { name: 'Legacy Mail', chainId: 1 },
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ],
        Mail: [{ name: 'contents', type: 'string' }],
      },
      message: { contents: 'Hello V3' },
    });
    const site = {
      origin: ORIGIN,
      name: 'Aave',
      icon: '',
      chain: CHAINS_ENUM.ETH,
      isSigned: true,
      isTop: false,
      isConnected: true,
    };
    const terminalPayloads = new Map<string, TerminalDisplayPayload>([
      ['term-v1', { kind: 'eth_signTypedData_v1', typedDataJson: v1Json }],
      ['term-v3', { kind: 'eth_signTypedData_v3', typedDataJson: v3Json }],
    ]);
    const terminalRequests: TerminalSigningRequestView[] = [
      makeTerminalView({
        requestId: 'term-v1',
        signingKind: 'eth_signTypedData_v1',
        operation: 'eth_signTypedData_v1',
        settledAt: 700_000,
      }),
      makeTerminalView({
        requestId: 'term-v3',
        signingKind: 'eth_signTypedData_v3',
        operation: 'eth_signTypedData_v3',
        settledAt: 800_000,
      }),
    ];

    const distinctV1 = JSON.stringify([
      { type: 'string', name: 'Message', value: 'Popup V1' },
    ]);
    const merged = mergeTerminalAndPopupRequests({
      terminalRequests,
      getTerminalDisplayPayload: (id) => terminalPayloads.get(id),
      signTextHistory: {
        [ACCOUNT]: [
          // Duplicate of term-v1 via unversioned ethSignTypedData -> skipped
          { site, createAt: 701_000, text: v1Json, type: 'ethSignTypedData' },
          // Duplicate of term-v3 -> skipped
          { site, createAt: 801_000, text: v3Json, type: 'ethSignTypedDataV3' },
          // Distinct V1 signed directly in popup -> kept with display payload
          {
            site,
            createAt: 900_000,
            text: distinctV1,
            type: 'ethSignTypedDataV1',
          },
        ],
      },
    });

    expect(merged).toHaveLength(3);
    const popupV1 = merged.find((r) =>
      r.requestId.startsWith(POPUP_HISTORY_ID_PREFIX)
    )!;
    expect(popupV1).toMatchObject({
      signingKind: 'eth_signTypedData_v1',
      summary: { title: 'Sign typed data (V1)' },
    });
    const entry = findPopupSignedEntry(popupV1.requestId, {
      terminalRequests,
      getTerminalDisplayPayload: (id) => terminalPayloads.get(id),
      signTextHistory: {
        [ACCOUNT]: [
          {
            site,
            createAt: 900_000,
            text: distinctV1,
            type: 'ethSignTypedDataV1',
          },
        ],
      },
    });
    expect(entry?.displayPayload).toEqual({
      kind: 'eth_signTypedData_v1',
      typedDataJson: distinctV1,
    });
  });
});
