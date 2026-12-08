/** @jest-environment node */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import BigNumber from 'bignumber.js';
import {
  ERC1967_IMPLEMENTATION_SLOT,
  resolveUnwrapAccessList,
} from '@/utils/eip7702AccessList';

// The package ships ESM-only and is not transformed by jest.
jest.mock('@rabby-wallet/rabby-swap', () => ({
  WrapTokenAddressMap: {
    BASE: '0x4200000000000000000000000000000000000006',
  },
}));
jest.mock('consts', () => ({
  KEYRING_CLASS: {
    PRIVATE_KEY: 'Simple Key Pair',
    MNEMONIC: 'HD Key Tree',
  },
}));

const USER = '0xc34cbe021f3b28ca8f949ee8c16cd5d29546f9d2';
const DELEGATE = '0x7702cb554e6bfb442cb743a7df23154544a7176c';
const IMPLEMENTATION = '0x000100abaad02f1cfc8bbe32bd5a564817339e72';
const WETH = '0x4200000000000000000000000000000000000006';
const ROUTER = '0x1111111254eeb25477b68fb85ed929f73a960582';
const accessList = [
  { address: USER, storageKeys: [ERC1967_IMPLEMENTATION_SLOT] },
  { address: IMPLEMENTATION, storageKeys: [] },
];
const chainObj = {
  id: 8453,
  enum: 'BASE',
  serverId: 'base',
  nativeTokenAddress: 'base',
};

// Run the production swap closures with isolated services, without mounting
// the wallet or starting its network-backed background services.
const loadWallet = (context: Record<string, unknown>) => {
  const path = 'background/controller/wallet.ts';
  const names = [
    'getSwapTxAccessList',
    'dexSwap',
    'buildDexSwapTxs',
    'buildDexSwap',
  ];
  const source = ts.createSourceFile(
    path,
    readFileSync(resolve(__dirname, '../../src', path), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const members: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyDeclaration(node) &&
      names.includes(node.name.getText(source))
    )
      members.push(node.getText(source));
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (members.length !== names.length) throw new Error('Missing swap members');
  const exports: Record<string, any> = {};
  runInNewContext(
    ts.transpileModule(
      `export class Subject {
        requestETHRpc = requestETHRpc;
        sendRequest = sendRequest;
        approveToken = approveToken;
        ${members.join('\n')}
      }`,
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
        },
      }
    ).outputText,
    { ...context, exports }
  );
  return new exports.Subject();
};

const setup = ({
  type = 'Simple Key Pair',
  rpcDown = false,
}: { type?: string; rpcDown?: boolean } = {}) => {
  const account = { address: USER, type, brandName: type };
  const requestETHRpc = jest.fn(
    async ({ method, params }: { method: string; params: any[] }) => {
      if (rpcDown) throw new Error('rpc down');
      if (method === 'eth_getStorageAt')
        return `0x${IMPLEMENTATION.slice(2).padStart(64, '0')}`;
      return params[0] === USER
        ? `0xef0100${DELEGATE.slice(2)}`
        : `0x6080${ERC1967_IMPLEMENTATION_SLOT.slice(2)}5460`;
    }
  );
  const sendRequest = jest.fn(async (data: any) => data);
  const wallet = loadWallet({
    requestETHRpc,
    sendRequest,
    approveToken: jest.fn(),
    resolveUnwrapAccessList,
    BigNumber,
    preferenceService: { getCurrentAccount: async () => account },
    findChainByEnum: () => chainObj,
    t: (key: string) => key,
    shouldUseTempoBatchTransaction: () => false,
    buildTempoBatchTransaction: jest.fn(),
    swapService: { addTx: jest.fn() },
    transactionHistoryService: { addCacheHistoryData: jest.fn() },
    getTxMatchData: jest.fn(),
    unTriggerTxCounter: {
      increase: jest.fn(),
      decrease: jest.fn(),
      reset: jest.fn(),
    },
  });
  return { wallet, account, requestETHRpc, sendRequest };
};

const swapParams = (to = WETH) => ({
  chain: 'BASE',
  quote: {
    tx: {
      from: USER,
      to,
      data: `0x2e1a7d4d${'4e0d2f5c8a400'.padStart(64, '0')}`,
      value: '0',
    },
    fromTokenAmount: '1373113147630592',
  },
  needApprove: false,
  spender: WETH,
  pay_token_id: WETH,
  unlimited: false,
  gasPrice: 1_000_000,
  shouldTwoStepApprove: false,
  swapPreferMEVGuarded: false,
});

describe('swap unwrap access list', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  test.each(['Simple Key Pair', 'HD Key Tree'])(
    'buildDexSwap attaches the list for a delegated %s account',
    async (type) => {
      const { wallet, account, requestETHRpc } = setup({ type });

      const txs = await wallet.buildDexSwap(swapParams());

      expect(txs).toHaveLength(1);
      expect(txs[0]).toMatchObject({
        from: USER,
        to: WETH,
        chainId: 8453,
        gasPrice: '0xf4240',
        isSwap: true,
        accessList,
      });
      expect(requestETHRpc).toHaveBeenCalledWith(
        { method: 'eth_getCode', params: [USER, 'latest'] },
        'base',
        account
      );
    }
  );

  test('dexSwap sends the unwrap with the list', async () => {
    const { wallet, sendRequest } = setup();

    await wallet.dexSwap(swapParams());

    expect(sendRequest).toHaveBeenCalledTimes(1);
    expect(sendRequest.mock.calls[0][0]).toMatchObject({
      method: 'eth_sendTransaction',
      params: [{ to: WETH, isSwap: true, accessList }],
    });
  });

  test.each([
    ['a hardware account', { type: 'Ledger Hardware' }, WETH, 0],
    ['a Safe account', { type: 'Gnosis' }, WETH, 0],
    ['a swap that is not an unwrap', {}, ROUTER, 0],
    ['an RPC failure', { rpcDown: true }, WETH, 1],
  ])('leaves the tx unchanged for %s', async (_name, options, to, rpcCalls) => {
    const { wallet, requestETHRpc, sendRequest } = setup(options);

    const [built] = await wallet.buildDexSwap(swapParams(to));
    await wallet.dexSwap(swapParams(to));

    const [sent] = sendRequest.mock.calls[1][0].params;
    for (const tx of [built, sent]) {
      expect(tx).toMatchObject({ from: USER, to, isSwap: true });
      expect(tx).not.toHaveProperty('accessList');
    }
    expect(requestETHRpc).toHaveBeenCalledTimes(rpcCalls * 2);
  });
});
