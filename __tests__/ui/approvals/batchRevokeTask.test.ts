/**
 * Pins the batch revoke queue on both approvals pages: what each row shows as
 * the queue runs, and what the wallet is asked to build and sign. The popup
 * runs it on its batch revoke route, the web page in its batch revoke modal.
 * `sendTransaction` is the signing boundary, so a fake stands in for it and
 * records every request it gets.
 */
import BigNumber from 'bignumber.js';
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { VirtuosoMockContext } from 'react-virtuoso';

import { makeFakeWallet, settle, WalletCall } from './harness';

// swc defines a module's exports as read-only getters, which jest.spyOn cannot
// replace, so mount() wraps the hook through this mock.
jest.mock('@/ui/views/ManageBatchApprovals/hooks/useBatchRevokeTask', () => {
  const actual = jest.requireActual(
    '@/ui/views/ManageBatchApprovals/hooks/useBatchRevokeTask'
  );
  return {
    ...actual,
    useBatchRevokeTask: jest.fn(actual.useBatchRevokeTask),
  };
});
jest.mock('@/ui/utils/sendTransaction', () => ({
  ...jest.requireActual('@/ui/utils/sendTransaction'),
  sendTransaction: jest.fn(),
}));

/* eslint-disable @typescript-eslint/no-var-requires */
const { FailedCode, sendTransaction } = require('@/ui/utils/sendTransaction');
const { markParentForAssetItemSpender } = require('@/utils/approval');
const { EVENTS, KEYRING_CLASS } = require('@/constant');
const eventBus = require('@/eventBus').default;
/* eslint-enable @typescript-eslint/no-var-requires */

const CHAIN = 'eth';
const GA = { category: 'Security', source: 'tokenApproval' };
const GAS = {
  gasCostUsd: new BigNumber(1.5),
  gasCostAmount: new BigNumber(0.001),
  nativeTokenSymbol: 'ETH',
};
const LEDGER_NOTICE = 'Your ledger is not connected';

/* ------------------------------------------------------------------ rows */

const protocolOf = (spender: string) => ({
  id: `proto-${spender}`,
  name: `Protocol ${spender}`,
  logo_url: '',
  chain: CHAIN,
});

const contractOf = (spender: string, contractFor: string) => ({
  type: 'contract',
  id: spender,
  chain: CHAIN,
  name: `Contract ${spender}`,
  logo_url: '',
  risk_level: 'safe',
  contractFor,
  list: [],
});

function tokenRow(spenderId: string, tokenId: string, permit2Id?: string) {
  const spender = {
    id: spenderId,
    permit2_id: permit2Id,
    protocol: protocolOf(spenderId),
    risk_level: 'safe',
    value: 1e30,
  };
  const token = {
    id: tokenId,
    name: `Token ${tokenId}`,
    symbol: 'TKN',
    logo_url: '',
    chain: CHAIN,
    spenders: [spender],
  };
  const parent = {
    type: 'token',
    id: tokenId,
    name: token.name,
    logo_url: '',
    risk_level: 'safe',
    chain: CHAIN,
    balance: 1,
    list: [spender],
  };
  markParentForAssetItemSpender(
    spender,
    parent,
    contractOf(spenderId, 'token'),
    token
  );
  const revoke = {
    approvalType: 'contract',
    chainServerId: CHAIN,
    permit2Id,
    tokenId,
    id: tokenId,
    spender: spenderId,
  };
  return { row: spender, revoke };
}

function nftRow(
  spenderId: string,
  contractId: string,
  kind: { innerId: string } | { collection: string }
) {
  const spender = {
    id: spenderId,
    protocol: protocolOf(spenderId),
    risk_level: 'safe',
    value: 1,
  };
  const isToken = 'innerId' in kind;
  const asset = isToken
    ? {
        id: `nft-${kind.innerId}`,
        contract_id: contractId,
        inner_id: kind.innerId,
        chain: CHAIN,
        name: null,
        symbol: 'NFT',
        contract_name: `NFT ${contractId}`,
        is_erc721: true,
        is_erc1155: false,
        amount: '1',
        spender,
      }
    : {
        chain: CHAIN,
        contract_id: contractId,
        contract_name: kind.collection,
        amount: '1',
        is_erc721: false,
        is_erc1155: true,
        spender,
      };
  const parent = {
    type: 'nft',
    id: contractId,
    name: `NFT ${contractId}`,
    logo_url: '',
    risk_level: 'safe',
    chain: CHAIN,
    amount: '1',
    list: [spender],
    ...(isToken ? { nftToken: asset } : { nftContract: asset }),
  };
  markParentForAssetItemSpender(
    spender,
    parent,
    contractOf(spenderId, 'nft'),
    asset
  );
  const revoke = isToken
    ? {
        approvalType: 'contract',
        chainServerId: CHAIN,
        contractId,
        permit2Id: undefined,
        spender: spenderId,
        abi: 'ERC721',
        nftTokenId: kind.innerId,
        isApprovedForAll: false,
      }
    : {
        approvalType: 'contract',
        chainServerId: CHAIN,
        contractId,
        permit2Id: undefined,
        spender: spenderId,
        nftTokenId: null,
        nftContractName: kind.collection,
        abi: 'ERC1155',
        isApprovedForAll: true,
      };
  return { row: spender, revoke };
}

/**
 * Four rows to revoke (a token, a Permit2 token, an NFT and a collection) mixed
 * with rows that are not in the revoke list, one of them a near miss of the
 * Permit2 row. The revoke list is in reverse order.
 */
function makeBatch() {
  const a = tokenRow('0xa', '0xtoka');
  const b = tokenRow('0xb', '0xtokb', '0xpermit2');
  const c = nftRow('0xc', '0xnftc', { innerId: '7' });
  const d = nftRow('0xd', '0xnftd', { collection: 'Collection D' });
  const notSelected = [
    tokenRow('0xe', '0xtoke'),
    tokenRow('0xb', '0xtokb'),
    nftRow('0xc', '0xnftc', { innerId: '8' }),
  ];
  return {
    a,
    b,
    c,
    d,
    dataSource: [
      a.row,
      notSelected[0].row,
      b.row,
      notSelected[1].row,
      c.row,
      notSelected[2].row,
      d.row,
    ],
    revokeList: [d.revoke, c.revoke, b.revoke, a.revoke],
  };
}

/* ------------------------------------------------------- wallet and signer */

const BUILDERS: Record<string, (args: any[]) => string> = {
  approveToken: (args) => args[2],
  lockdownPermit2: (args) => args[0].tokenSpenders[0].spender,
  revokeNFTApprove: (args) => args[0].spender,
};

/** The harness wallet, with the three revoke builders returning a tx. */
function makeWallet(calls: WalletCall[]) {
  const wallet = makeFakeWallet(
    { address: '0x1', usedChains: [], tokensByChain: {}, nftsByChain: {} },
    calls
  );
  return new Proxy(wallet, {
    get(target, key: string) {
      const value = target[key];
      const spenderOf = BUILDERS[key];
      if (!spenderOf) return value;
      return async (...args: any[]) => {
        await value(...args);
        return { params: [{ builtBy: key, spender: spenderOf(args) }] };
      };
    },
  });
}

type Outcome =
  | { ok: true; gasAccount?: boolean }
  | { reject: unknown }
  | { hold: true };

type Held = {
  args: any;
  resolve: () => void;
  reject: (e: unknown) => void;
};

let calls: WalletCall[];
let wallet: any;
let outcomes: Record<string, Outcome[]>;
let held: Held[];

const okResult = (spender: string) => ({
  txHash: `0xhash-${spender}`,
  gasCost: GAS,
});

beforeEach(() => {
  calls = [];
  wallet = makeWallet(calls);
  outcomes = {};
  held = [];
  sendTransaction.mockImplementation(async (args: any) => {
    const spender = args.tx.spender;
    calls.push({
      method: 'sendTransaction',
      args: [
        {
          keys: Object.keys(args).sort(),
          tx: args.tx,
          ignoreGasCheck: args.ignoreGasCheck,
          chainServerId: args.chainServerId,
          sig: args.sig,
          autoUseGasAccount: args.autoUseGasAccount,
          ga: args.ga,
          pageWallet: args.wallet === wallet,
        },
      ],
    });
    const outcome = outcomes[spender]?.shift() ?? { ok: true };
    if ('hold' in outcome) {
      return new Promise((resolve, reject) => {
        held.push({ args, resolve: () => resolve(okResult(spender)), reject });
      });
    }
    if ('reject' in outcome) throw outcome.reject;
    if (outcome.gasAccount) args.onUseGasAccount();
    args.onProgress('builded');
    args.onProgress('signed');
    return okResult(spender);
  });

  // jsdom has no layout; the web status cell scrolls the pending row into view.
  Element.prototype.scrollIntoView = () => {};
  document.title = 'Rabby Wallet';
  (navigator as any).hid = undefined;
  (navigator as any).usb = {
    getDevices: async () => [],
    addEventListener() {},
    removeEventListener() {},
  };

  /* eslint-disable @typescript-eslint/no-var-requires */
  const { useGasAccountStore } = require('@/ui/state/gasAccount');
  /* eslint-enable @typescript-eslint/no-var-requires */
  useGasAccountStore.setState({ sig: 'gas-sig', accountId: 'gas-id' });
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** What the wallet was asked to build and sign, in order. */
const signingCalls = () =>
  calls.filter((c) => c.method in BUILDERS || c.method === 'sendTransaction');

const sentSpenders = () =>
  calls
    .filter((c) => c.method === 'sendTransaction')
    .map((c) => (c.args[0] as any).tx.spender);

const signRequest = (
  spender: string,
  builtBy: string,
  ignoreGasCheck = false
) => ({
  method: 'sendTransaction',
  args: [
    {
      keys: [
        'autoUseGasAccount',
        'chainServerId',
        'ga',
        'ignoreGasCheck',
        'onProgress',
        'onUseGasAccount',
        'sig',
        'tx',
        'wallet',
      ],
      tx: { builtBy, spender },
      ignoreGasCheck,
      chainServerId: CHAIN,
      sig: 'gas-sig',
      autoUseGasAccount: true,
      ga: GA,
      pageWallet: true,
    },
  ],
});

/* ------------------------------------------------------------------ pages */

type Page = {
  name: 'popup' | 'web';
  render: (batch: ReturnType<typeof makeBatch>) => React.ReactElement;
  unknownErrorCode: string;
  pausesOnBackdrop: boolean;
  pausesOnBlur: boolean;
  setsTitle: boolean;
  /** Spenders signed, in order, when "still revoke" re-adds 0xa while 0xb signs. */
  stillRevokeOrder: string[];
};

const PAGES: Page[] = [
  {
    name: 'popup',
    render: ({ revokeList, dataSource }) => {
      /* eslint-disable @typescript-eslint/no-var-requires */
      const { MemoryRouter } = require('react-router');
      const {
        ManageBatchRevokeApprovals,
      } = require('@/ui/views/ManageBatchApprovals');
      /* eslint-enable @typescript-eslint/no-var-requires */
      return React.createElement(
        MemoryRouter,
        {
          initialEntries: [
            {
              pathname: '/revoke-approvals/batch-revoke',
              state: { revokeList, dataSource },
            },
          ],
        },
        React.createElement(ManageBatchRevokeApprovals)
      );
    },
    unknownErrorCode: 'SubmitTxFailed',
    pausesOnBackdrop: true,
    pausesOnBlur: false,
    setsTitle: false,
    stillRevokeOrder: ['0xa', '0xb', '0xa', '0xc', '0xd'],
  },
  {
    name: 'web',
    render: ({ revokeList, dataSource }) => {
      /* eslint-disable @typescript-eslint/no-var-requires */
      const {
        useBatchRevokeModal,
      } = require('@/ui/views/DesktopProfile/components/ApprovalsTabPane/components/BatchRevoke/useBatchRevokeModal');
      const {
        useCurrentAccount,
      } = require('@/ui/hooks/backgroundState/useAccount');
      const { MemoryRouter } = require('react-router');
      /* eslint-enable @typescript-eslint/no-var-requires */
      const WebBatchRevoke = () => {
        const account = useCurrentAccount();
        const { show, node } = useBatchRevokeModal({
          revokeList,
          dataSource,
          isDesktop: true,
          accountType: account?.type,
          onDone: () => {},
          onClose: () => {},
        });
        React.useEffect(() => show(), [show]);
        return node;
      };
      // The desktop page renders this modal inside its router.
      return React.createElement(
        MemoryRouter,
        null,
        React.createElement(WebBatchRevoke)
      );
    },
    unknownErrorCode: 'DefaultFailed',
    pausesOnBackdrop: false,
    pausesOnBlur: true,
    setsTitle: true,
    stillRevokeOrder: ['0xa', '0xb', '0xc', '0xd', '0xa'],
  },
];

type Mounted = {
  task: () => any;
  unmount: () => Promise<void>;
};

async function mount(
  page: Page,
  batch: ReturnType<typeof makeBatch>,
  accountType = 'HD Key Tree'
): Promise<Mounted> {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { WalletProvider } = require('@/ui/utils/WalletContext');
  const { useAccountStore } = require('@/ui/state/account');
  const taskModule = require('@/ui/views/ManageBatchApprovals/hooks/useBatchRevokeTask');
  /* eslint-enable @typescript-eslint/no-var-requires */

  let current: any;
  const { useBatchRevokeTask } = jest.requireActual(
    '@/ui/views/ManageBatchApprovals/hooks/useBatchRevokeTask'
  );
  jest
    .mocked(taskModule.useBatchRevokeTask)
    .mockImplementation((...args: unknown[]) => {
      current = useBatchRevokeTask(...args);
      return current;
    });

  useAccountStore.setState({
    currentAccount: {
      address: '0x1',
      type: accountType,
      brandName: accountType,
    },
  });

  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(
      React.createElement(
        WalletProvider,
        { wallet },
        React.createElement(
          VirtuosoMockContext.Provider,
          { value: { viewportHeight: 1e6, itemHeight: 52 } },
          page.render(batch)
        )
      )
    );
  });
  await settle();
  return {
    task: () => current,
    unmount: async () => {
      await act(async () => root.unmount());
      el.remove();
      document.body.innerHTML = '';
    },
  };
}

async function run(fn: () => void) {
  await act(async () => {
    fn();
  });
  await settle(5);
}

const rows = (task: any) =>
  task.list.map((row: any) => [
    `${row.id}:${row.permit2_id || ''}`,
    row.$status,
  ]);

/* ------------------------------------------------------------------ tests */

describe.each(PAGES)('$name batch revoke', (page) => {
  test('runs the selected rows in list order and reports each one', async () => {
    const batch = makeBatch();
    outcomes['0xb'] = [
      {
        reject: {
          name: FailedCode.GasTooHigh,
          message: 'gas too high',
          gasCost: { gasCostUsd: new BigNumber(9) },
        },
      },
    ];
    outcomes['0xc'] = [{ reject: new Error('boom') }];
    outcomes['0xd'] = [{ ok: true, gasAccount: true }];
    const { task, unmount } = await mount(page, batch);

    expect(task().status).toBe('idle');
    expect(rows(task())).toEqual([
      ['0xa:', undefined],
      ['0xb:0xpermit2', undefined],
      ['0xc:', undefined],
      ['0xd:', undefined],
    ]);
    expect(task().totalApprovals).toBe(4);
    expect(task().revokedApprovals).toBe(0);
    expect(task().currentApprovalIndex).toBe(-1);

    await run(() => task().start());

    expect(rows(task())).toEqual([
      ['0xa:', { status: 'success', txHash: '0xhash-0xa', gasCost: GAS }],
      [
        '0xb:0xpermit2',
        {
          status: 'fail',
          failedCode: FailedCode.GasTooHigh,
          failedReason: 'gas too high',
          gasCost: { gasCostUsd: new BigNumber(9) },
        },
      ],
      [
        '0xc:',
        {
          status: 'fail',
          failedCode: page.unknownErrorCode,
          failedReason: 'boom',
          gasCost: undefined,
        },
      ],
      ['0xd:', { status: 'success', txHash: '0xhash-0xd', gasCost: GAS }],
    ]);
    expect(task().status).toBe('completed');
    expect(task().txStatus).toBe('idle');
    expect(task().revokedApprovals).toBe(2);
    expect(task().currentApprovalIndex).toBe(-1);

    expect(signingCalls()).toEqual([
      {
        method: 'approveToken',
        args: [
          CHAIN,
          '0xtoka',
          '0xa',
          0,
          { ga: GA },
          undefined,
          undefined,
          true,
        ],
      },
      signRequest('0xa', 'approveToken'),
      {
        method: 'lockdownPermit2',
        args: [
          {
            id: '0xpermit2',
            chainServerId: CHAIN,
            tokenSpenders: [{ token: '0xtokb', spender: '0xb' }],
          },
          true,
        ],
      },
      signRequest('0xb', 'lockdownPermit2'),
      { method: 'revokeNFTApprove', args: [batch.c.revoke, undefined, true] },
      signRequest('0xc', 'revokeNFTApprove'),
      { method: 'revokeNFTApprove', args: [batch.d.revoke, undefined, true] },
      signRequest('0xd', 'revokeNFTApprove'),
    ]);
    await unmount();
  }, 60000);

  test('reports the signing progress of the row in flight', async () => {
    outcomes['0xa'] = [{ hold: true }];
    const { task, unmount } = await mount(page, makeBatch());

    await run(() => task().start());
    expect(task().status).toBe('active');
    expect(task().currentApprovalIndex).toBe(0);
    expect(task().list[0].$status).toEqual({ status: 'pending' });
    expect(task().txStatus).toBe('idle');

    await run(() => held[0].args.onUseGasAccount());
    expect(task().list[0].$status).toEqual({
      status: 'pending',
      isGasAccount: true,
    });
    await run(() => held[0].args.onProgress('builded'));
    expect(task().txStatus).toBe('sended');
    await run(() => held[0].args.onProgress('signed'));
    expect(task().txStatus).toBe('signed');

    await run(() => held[0].resolve());
    expect(task().txStatus).toBe('idle');
    expect(task().status).toBe('completed');
    expect(task().revokedApprovals).toBe(4);
    expect(sentSpenders()).toEqual(['0xa', '0xb', '0xc', '0xd']);
    await unmount();
  }, 60000);

  test('pause stops before the next row and continue resumes', async () => {
    outcomes['0xa'] = [{ hold: true }];
    const { task, unmount } = await mount(page, makeBatch());

    await run(() => task().start());
    await run(() => task().pause());
    expect(task().status).toBe('paused');
    await run(() => held[0].resolve());
    expect(task().list[0].$status.status).toBe('success');
    expect(task().list[1].$status).toBeUndefined();
    expect(task().status).toBe('paused');
    expect(sentSpenders()).toEqual(['0xa']);

    await run(() => task().continue());
    expect(task().status).toBe('completed');
    expect(sentSpenders()).toEqual(['0xa', '0xb', '0xc', '0xd']);
    await unmount();
  }, 60000);

  test('a PRESS_BACKDROP rejection fails the row', async () => {
    outcomes['0xa'] = [{ reject: 'PRESS_BACKDROP' }];
    const { task, unmount } = await mount(page, makeBatch());

    await run(() => task().start());
    expect(task().list[0].$status).toEqual({
      status: 'fail',
      failedCode: page.unknownErrorCode,
      failedReason: undefined,
      gasCost: undefined,
    });

    if (page.pausesOnBackdrop) {
      expect(task().status).toBe('paused');
      expect(sentSpenders()).toEqual(['0xa']);
      await run(() => task().continue());
    }
    expect(task().status).toBe('completed');
    expect(sentSpenders()).toEqual(['0xa', '0xb', '0xc', '0xd']);
    await unmount();
  }, 60000);

  test('still revoke re-adds a failed row and skips the gas check', async () => {
    outcomes['0xa'] = [
      {
        reject: {
          name: FailedCode.GasTooHigh,
          message: 'gas too high',
          gasCost: { gasCostUsd: new BigNumber(9) },
        },
      },
      { ok: true },
    ];
    outcomes['0xb'] = [{ hold: true }];
    const { task, unmount } = await mount(page, makeBatch());

    await run(() => task().start());
    expect(task().list[0].$status.failedCode).toBe(FailedCode.GasTooHigh);

    await run(() => {
      task().addRevokeTask(task().list[0], 0, true);
      task().continue();
    });
    await run(() => held[0].resolve());

    expect(task().status).toBe('completed');
    expect(sentSpenders()).toEqual(page.stillRevokeOrder);
    const retry = calls.filter(
      (c) =>
        c.method === 'sendTransaction' &&
        (c.args[0] as any).tx.spender === '0xa'
    )[1];
    expect(retry).toEqual(signRequest('0xa', 'approveToken', true));
    expect(task().list[0].$status).toEqual({
      status: 'success',
      txHash: '0xhash-0xa',
      gasCost: GAS,
    });
    expect(task().revokedApprovals).toBe(4);
    await unmount();
  }, 60000);

  test('window blur and the document title', async () => {
    outcomes['0xa'] = [{ hold: true }];
    const { task, unmount } = await mount(page, makeBatch());

    await run(() => task().start());
    expect(document.title).toBe(
      page.setsTitle ? 'Approvals - Batch Revoke (0/4)' : 'Rabby Wallet'
    );

    await run(() => window.dispatchEvent(new Event('blur')));
    expect(task().status).toBe(page.pausesOnBlur ? 'paused' : 'active');
    expect(document.title).toBe(
      page.setsTitle ? 'Approvals - Paused' : 'Rabby Wallet'
    );

    await run(() => held[0].resolve());
    if (page.pausesOnBlur) {
      expect(sentSpenders()).toEqual(['0xa']);
      await run(() => task().continue());
    }
    expect(task().status).toBe('completed');
    expect(document.title).toBe('Rabby Wallet');
    await unmount();
  }, 60000);

  test('a locked Ledger pauses and re-signs the row in flight first', async () => {
    (navigator as any).hid = {
      getDevices: async () => [{ vendorId: 11415 }],
      addEventListener() {},
      removeEventListener() {},
    };
    outcomes['0xa'] = [{ hold: true }];
    const { task, unmount } = await mount(
      page,
      makeBatch(),
      KEYRING_CLASS.HARDWARE.LEDGER
    );

    await run(() => task().start());
    expect(task().status).toBe('active');
    expect(document.body.textContent).not.toContain(LEDGER_NOTICE);

    await run(() =>
      eventBus.emit(EVENTS.COMMON_HARDWARE.REJECTED, 'LockedDeviceError 0x5515')
    );
    expect(task().status).toBe('paused');
    expect(document.body.textContent).toContain(LEDGER_NOTICE);

    await run(() =>
      held[0].reject({ name: FailedCode.SubmitTxFailed, message: 'locked' })
    );
    expect(task().list[0].$status.failedCode).toBe(FailedCode.SubmitTxFailed);
    expect(sentSpenders()).toEqual(['0xa']);

    await run(() => task().continue());
    expect(task().status).toBe('completed');
    expect(sentSpenders()).toEqual(['0xa', '0xa', '0xb', '0xc', '0xd']);
    expect(task().list[0].$status.status).toBe('success');
    await unmount();
  }, 60000);

  test('a disconnected Ledger pauses without re-signing', async () => {
    outcomes['0xa'] = [{ hold: true }];
    outcomes['0xb'] = [{ hold: true }];
    const { task, unmount } = await mount(
      page,
      makeBatch(),
      KEYRING_CLASS.HARDWARE.LEDGER
    );

    await run(() => task().start());
    expect(task().status).toBe('paused');
    expect(document.body.textContent).toContain(LEDGER_NOTICE);

    await run(() => held[0].resolve());
    expect(task().list[0].$status.status).toBe('success');
    expect(sentSpenders()).toEqual(['0xa']);

    await run(() => task().continue());
    expect(task().status).toBe('paused');
    expect(sentSpenders()).toEqual(['0xa', '0xb']);
    await unmount();
  }, 60000);
});
