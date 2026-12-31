import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { BalanceChange } from '@rabby-wallet/rabby-api/dist/types';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import { BalanceChangePanel } from '@/ui/terminal/pages/Security/Signatures/actions/ActionPrimitives';
import { ParsedActionPanel } from '@/ui/terminal/pages/Security/Signatures/actions/ParsedActionPanel';
import {
  TextActionCards,
  TextActionCardsProps,
} from '@/ui/terminal/pages/Security/Signatures/actions/TextActionCards';
import {
  TxActionCards,
  TxActionItem,
} from '@/ui/terminal/pages/Security/Signatures/actions/TxActionCards';
import {
  TypedDataActionCards,
  TypedDataActionItem,
} from '@/ui/terminal/pages/Security/Signatures/actions/TypedDataActionCards';

jest.mock('@/i18n', () => {
  const messages = jest.requireActual('../../_raw/locales/en/messages.json');
  return {
    t: (key: string, values: Record<string, unknown> = {}) =>
      key
        .split('.')
        .reduce((obj, part) => obj[part], messages)
        .replace(/{{(\w+)}}/g, (_: string, name: string) => values[name]),
  };
});
jest.mock('react-i18next', () => {
  const i18n = jest.requireMock('@/i18n');
  return { useTranslation: () => i18n };
});
jest.mock('@/utils/chain', () => ({
  findChainByID: (id: number) =>
    id === 1
      ? { name: 'Ethereum', serverId: 'eth', nativeTokenSymbol: 'ETH' }
      : undefined,
  findChainByServerID: (id: string) =>
    id === 'base' ? { name: 'Base', serverId: id } : undefined,
}));
jest.mock('@/ui/state/walletStatus', () => ({
  useWalletStatusStore: () => true,
}));
jest.mock('@/ui/utils/token', () => ({
  getTokenSymbol: (token: { symbol: string }) => token.symbol,
}));
jest.mock('@/ui/utils', () => ({
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}));

const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
afterAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});
beforeEach(() => {
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  jest.restoreAllMocks();
});

function render(element: React.ReactElement) {
  act(() => root.render(element));
}

// Keep adjacent chips and captions separate in jsdom, which lacks innerText.
function visibleText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent!.trim();
  return Array.from(node.childNodes, visibleText).filter(Boolean).join(' ');
}

function expectCard(title: string, rows: Record<string, string>) {
  const heading = Array.from(container.querySelectorAll('h3')).find(
    (h) => h.textContent === title
  );
  expect(heading).toBeDefined();
  const labels = Array.from(
    heading!.closest('section')!.querySelectorAll('span')
  );
  for (const [label, value] of Object.entries(rows)) {
    const field = labels.find(
      (el) => el.textContent === label && el.nextElementSibling
    );
    const cell = field?.nextElementSibling;
    expect({ [label]: cell && visibleText(cell) }).toEqual({ [label]: value });
  }
}

function checkRawToggle(raw: string) {
  const previews = () =>
    Array.from(container.querySelectorAll('pre'), (el) => el.textContent);
  const toggle = (label: string) => {
    const button = Array.from(container.querySelectorAll('button')).find(
      (el) => el.textContent === label
    );
    expect(button).toBeDefined();
    act(() => button!.click());
  };
  expect(previews()).not.toContain(raw);
  toggle('View Raw ›');
  expect(previews()).toContain(raw);
  toggle('Hide Raw');
  expect(previews()).not.toContain(raw);
}

const spender = '0x' + 'a'.repeat(40);
const sender = '0x' + 'b'.repeat(40);
const shortSpender = '0xaaaaaa…aaaaaa';
const shortSender = '0xbbbbbb…bbbbbb';
const usdc = { id: 'usdc', symbol: 'USDC', amount: 1, decimals: 6 };
const eth = { id: 'eth', symbol: 'ETH', amount: 2 };
const weth = { id: 'weth', symbol: 'WETH', amount: 2 };
const collection = { name: 'Owls' };
const nft = { id: '7', name: 'Owl #7', amount: 1, collection };
const otherNft = { ...nft, id: '9', name: 'Owl #9' };
const protocol = { name: 'Test Exchange' };
const site = {
  protocol,
  desc: 'Link wallet',
  user: sender,
  allow_origins: ['https://example.org'],
};
const multisig = { contract: { eth: { multisig: { name: 'Treasury' } } } };
const safe = { multisig_id: spender, desc: 'Treasury update' };
const safeRows = { 'Safe{Wallet}': shortSpender, Description: safe.desc };
const rawJson = JSON.stringify({
  primaryType: 'SafeTx',
  domain: { verifyingContract: spender },
});
const approval = { token: usdc, spender };
const bridge = {
  payToken: usdc,
  receiveToken: { ...eth, chain: 'base', min_amount: 1.5 },
};
const bridgeRows = {
  'Send token': '1.0000 USDC',
  'Minimum Receive': '1.5000 ETH',
  'Receive chain': 'Base',
};

// Only the parser fields used by each card are needed in these fixtures.
type CardCase<Item extends { data: object }> = [
  kind: keyof Item['data'],
  title: string,
  payload: object,
  rows: Record<string, string>,
  requireData?: object
];

describe('TypedDataActionCards', () => {
  test('permit binds the balance, expiry, spender and protocol to the raw payload', () => {
    const now = 1800000000;
    jest.spyOn(Date, 'now').mockReturnValue(now * 1000);
    const permit = { ...approval, expire_at: now + 7200 };
    const raw = JSON.stringify({ primaryType: 'Permit', message: permit });
    const item = ({
      data: { permit },
      requireData: {
        token: { ...usdc, raw_amount: '7500000' },
        protocol,
        hasInteraction: true,
      },
    } as unknown) as TypedDataActionItem;
    render(<TypedDataActionCards actions={[item]} chainId={1} rawJson={raw} />);
    expectCard('Permit Token Approval', {
      Chain: 'Ethereum',
      'Approve token': '1.0000 USDC',
      'My balance': '7.5000 USDC',
      'Signature expire time': '2 hr',
      'Approve to': shortSpender,
      Protocol: protocol.name,
      'Interacted before': 'Yes',
    });
    expect(
      container.querySelector('button[title]')?.getAttribute('title')
    ).toBe(spender);
    checkRawToggle(raw);
  });

  const cases: CardCase<TypedDataActionItem>[] = [
    [
      'permit2',
      'Permit2 Token Approval',
      { ...approval, sig_expire_at: 1, expire_at: 1e12 },
      {
        'Approve token': '1.0000 USDC',
        'Signature expire time': 'Expired',
        'Approval expire time': 'Forever',
        'Approve to': shortSpender,
      },
    ],
    [
      'batchPermit2',
      'Permit2 Token Approval',
      { token_list: [usdc, eth], spender },
      {
        'Approve token': '1.0000 USDC',
        'My balance': '3.0000 ETH',
        'Approve to': shortSpender,
      },
      { tokens: [{ ...eth, amount: 3 }] },
    ],
    [
      'swapTokenOrder',
      'Token Order',
      { payToken: usdc, receiveToken: eth, receiver: spender },
      {
        'Pay token': '1.0000 USDC',
        'Minimum Receive': '2.0000 ETH',
        Receiver: shortSpender + ' Not the payment address',
      },
      { sender },
    ],
    [
      'buyNFT',
      'NFT Order',
      { pay_token: usdc, receive_nft: nft },
      {
        'Pay token': '1.0000 USDC',
        'Receive NFT': 'Owl #7 Owls',
        'List on': shortSpender,
      },
      { id: spender },
    ],
    [
      'sellNFT',
      'NFT Order',
      { pay_nft: nft, receive_token: eth, takers: [spender] },
      {
        'List NFT': 'Owl #7 Owls',
        'Receive token': '2.0000 ETH',
        'Specific buyer': shortSpender,
      },
    ],
    [
      'batchSellNFT',
      'NFT Order',
      { pay_nft_list: [nft, otherNft], receive_token: eth },
      {
        'List NFT (2)': 'Owl #7 Owls Owl #9 Owls',
        'Receive token': '2.0000 ETH',
      },
    ],
    [
      'signMultiSig',
      'Confirm Transaction',
      safe,
      {
        'Multisig address': shortSpender,
        Label: 'Treasury',
        Operation: 'SafeTx',
      },
      multisig,
    ],
    [
      'contractCall',
      'Contract Call',
      {},
      { 'Interact contract': shortSpender, Operation: 'SafeTx' },
    ],
    ['coboSafeCreate', 'Create Cobo Safe', safe, safeRows],
    [
      'coboSafeModificationRole',
      'Submit Safe Role Modification',
      safe,
      safeRows,
    ],
    [
      'coboSafeModificationDelegatedAddress',
      'Submit Delegated Address Modification',
      safe,
      safeRows,
    ],
    [
      'coboSafeModificationTokenApproval',
      'Submit Token Approval Modification',
      safe,
      safeRows,
    ],
    [
      'createKey',
      'Create Key',
      site,
      { 'Interact Dapp': protocol.name, Description: site.desc },
    ],
    [
      'verifyAddress',
      'Verify Address',
      site,
      { 'Interact Dapp': protocol.name, Description: site.desc },
    ],
    [
      'common',
      'Vote',
      { title: 'Vote', desc: 'Proposal 2' },
      { Description: 'Proposal 2' },
    ],
  ];
  test.each(cases)('%s', (kind, title, payload, rows, requireData = {}) => {
    const item = {
      data: { sender, actionType: kind, [kind]: payload },
      requireData,
    } as TypedDataActionItem;
    render(
      <TypedDataActionCards actions={[item]} chainId={1} rawJson={rawJson} />
    );
    expectCard(title, rows);
  });

  test('empty actions render no card, unknown actions preserve raw metadata', () => {
    render(<TypedDataActionCards actions={[]} chainId={1} rawJson={rawJson} />);
    expect(container.textContent).toBe('');
    const unknown = { data: {}, requireData: {} } as TypedDataActionItem;
    render(
      <TypedDataActionCards actions={[unknown]} chainId={1} rawJson={rawJson} />
    );
    expectCard('Unknown Signature Type', {
      'Primary type': 'SafeTx',
      'Contract address': shortSpender,
    });
    expect(container.textContent).toContain('could not identify this action');
    checkRawToggle(rawJson);
  });
});

describe('TxActionCards', () => {
  const cases: CardCase<TxActionItem>[] = [
    [
      'swap',
      'Swap Token',
      {
        payToken: usdc,
        receiveToken: eth,
        minReceive: { ...eth, amount: 1.8 },
        slippageTolerance: 0.005,
      },
      {
        Pay: '1.0000 USDC',
        Receive: '2.0000 ETH',
        'Minimum Receive': '1.8000 ETH',
        'Slippage tolerance': '0.50%',
      },
    ],
    [
      'multiSwap',
      'Swap Token',
      {
        payTokenList: [eth, weth],
        receiveTokenList: [{ ...usdc, min_amount: 0.9 }],
      },
      { Pay: '2.0000 ETH 2.0000 WETH', 'Minimum Receive': '0.9000 USDC' },
    ],
    [
      'swapLimitPay',
      'Swap Token Limit Pay',
      { payToken: { ...usdc, max_amount: 3 }, receiveToken: eth },
      { 'Maximum pay': '3.0000 USDC', Receive: '2.0000 ETH' },
    ],
    ['crossSwapToken', 'Swap Token and Cross Chain', bridge, bridgeRows],
    [
      'crossToken',
      'Cross Chain',
      { payToken: eth, receiveToken: bridge.receiveToken },
      { ...bridgeRows, 'Send token': '2.0000 ETH' },
    ],
    [
      'wrapToken',
      'Wrap Token',
      { payToken: eth, receiveToken: weth },
      { Pay: '2.0000 ETH', Receive: '2.0000 WETH' },
    ],
    [
      'unWrapToken',
      'Unwrap Token',
      { payToken: weth, receiveToken: eth },
      { Pay: '2.0000 WETH', Receive: '2.0000 ETH' },
    ],
    [
      'addLiquidity',
      'Add Liquidity',
      { token0: usdc, token1: eth },
      {
        'Add Token 1': '1.0000 USDC',
        'Add Token 2': '2.0000 ETH',
        'Pool Price': '1:2',
      },
      { poolRate: '1:2' },
    ],
    [
      'assetOrder',
      'Asset Order',
      {
        payTokenList: [eth],
        payNFTList: [],
        receiveTokenList: [],
        receiveNFTList: [nft],
        expireAt: 1,
      },
      { Pay: '2.0000 ETH', Receive: 'Owl #7', 'Expire time': 'Expired' },
    ],
    [
      'send',
      'Send Token',
      { token: usdc, to: spender },
      { 'Send token': '1.0000 USDC', 'Send to': shortSpender },
    ],
    [
      'sendNFT',
      'Send NFT',
      { nft: { ...nft, amount: 2 }, to: spender },
      { 'Send NFT': '2 × Owl #7', 'Send to': shortSpender },
    ],
    [
      'cancelTx',
      'Cancel Pending Transaction',
      { nonce: '42' },
      { Nonce: '42', 'Transaction to be canceled': '2' },
      { pendingTxs: [{}, {}] },
    ],
    [
      'deployContract',
      'Deploy a Contract',
      {},
      { Description: 'You are deploying a smart contract' },
    ],
    [
      'transferOwner',
      'Transfer Assets Ownership',
      { from: sender, to: spender },
      { From: shortSender, 'Transfer to': shortSpender },
    ],
    [
      'approveToken',
      'Token Approval',
      approval,
      {
        'Approve token': '1.0000 USDC',
        'Approve to': shortSpender,
        'My balance': '4.0000 USDC',
      },
      { token: { ...usdc, amount: 4 } },
    ],
    [
      'approveToken',
      'Token Approval',
      { token: { ...usdc, is_infinity: true }, spender },
      { 'Approve token': 'Unlimited USDC', 'Approve to': shortSpender },
    ],
    [
      'revokeToken',
      'Revoke Token Approval',
      approval,
      { 'Revoke token': 'USDC', 'Revoke from': shortSpender },
    ],
    [
      'revokePermit2',
      'Revoke Permit2 Approval',
      approval,
      { 'Revoke token': 'USDC', 'Revoke from': shortSpender },
    ],
    [
      'permit2BatchRevokeToken',
      'Batch Revoke Permit2 Approval',
      { revoke_list: [approval, { token: eth, spender }] },
      { 'Revoke token': 'USDC ETH', 'Revoke from': shortSpender },
    ],
    [
      'approveNFT',
      'NFT Approval',
      { nft, spender },
      { 'Approve NFT': 'Owl #7', 'Approve to': shortSpender },
    ],
    [
      'revokeNFT',
      'Revoke NFT Approval',
      { nft, spender },
      { 'Revoke NFT': 'Owl #7', 'Revoke from': shortSpender },
    ],
    [
      'approveNFTCollection',
      'NFT Collection Approval',
      { collection, spender },
      { 'Approve collection': 'Owls', 'Approve to': shortSpender },
    ],
    [
      'revokeNFTCollection',
      'Revoke NFT Collection',
      { collection, spender },
      { 'Revoke collection': 'Owls', 'Revoke from': shortSpender },
    ],
    [
      'pushMultiSig',
      'Submit Multisig Transaction',
      safe,
      { 'Multisig address': shortSpender, Protocol: 'Treasury' },
      multisig,
    ],
    [
      'contractCall',
      'Unknown Signature Type',
      {},
      {
        'Interact contract': shortSpender,
        Operation: 'stake',
        Pay: '1.0000 ETH',
      },
      {
        id: spender,
        call: { func: 'stake' },
        payNativeTokenAmount: '1000000000000000000',
        nativeTokenSymbol: 'ETH',
      },
    ],
    [
      'common',
      'Claim',
      {
        title: 'Claim',
        desc: 'Collect rewards',
        from: sender,
        receiver: spender,
      },
      { Description: 'Collect rewards', Receiver: shortSpender },
    ],
  ];
  test.each(cases)(
    '%s %s %#',
    (kind, title, payload, rows, requireData = {}) => {
      const item = { data: { [kind]: payload }, requireData } as TxActionItem;
      render(<TxActionCards actions={[item]} chainId={1} rawJson="{}" />);
      expectCard(title, rows);
    }
  );

  test('empty transaction keeps the raw payload available', () => {
    const raw = '{"data":"0x1234"}';
    render(<TxActionCards actions={[]} chainId={1} rawJson={raw} />);
    expectCard('Contract Call', { Chain: 'Ethereum' });
    expect(container.textContent).toContain('could not identify this action');
    checkRawToggle(raw);
  });
});

describe('BalanceChangePanel', () => {
  const changes = ({
    success: true,
    send_token_list: [usdc],
    receive_token_list: [eth],
    send_nft_list: [nft],
    receive_nft_list: [otherNft],
  } as unknown) as BalanceChange;
  test('distinguishes outgoing and incoming assets', () => {
    render(<BalanceChangePanel balanceChange={changes} />);
    expect(visibleText(container)).toBe(
      'Simulation Results - 1.0000 USDC - 1 Owl #7 + 2.0000 ETH + 1 Owl #9'
    );
  });
  test('failed simulation suppresses misleading balance rows', () => {
    const failed = {
      ...changes,
      success: false,
      error: { msg: 'Execution reverted' },
    } as BalanceChange;
    render(<BalanceChangePanel balanceChange={failed} />);
    expect(container.textContent).toContain('Simulation Failed');
    expect(container.textContent).toContain('Execution reverted');
    expect(container.textContent).not.toContain('USDC');
  });
});

describe('TextActionCards', () => {
  test.each([
    ['verifyAddress', 'Verify Address'],
    ['createKey', 'Create Key'],
  ])('%s', (kind, title) => {
    const data = { sender, [kind]: site } as TextActionCardsProps['data'];
    render(
      <TextActionCards data={data} requireData={null} message="Sign in" />
    );
    expectCard(title, {
      'Interact Dapp': protocol.name,
      Site: 'https://example.org',
      Address: shortSender,
      Description: site.desc,
    });
    expect(container.querySelector('pre')?.textContent).toBe('Sign in');
  });

  test('common retains consent warnings alongside the original text', () => {
    const data = {
      common: {
        title: 'Authorize',
        is_asset_changed: true,
        is_involving_privacy: true,
      },
    } as TextActionCardsProps['data'];
    render(
      <TextActionCards data={data} requireData={null} message="Authorize app" />
    );
    expectCard('Authorize', {});
    expect(container.textContent).toContain('may cause asset change');
    expect(container.textContent).toContain('may verify address ownership');
    expect(container.querySelector('pre')?.textContent).toBe('Authorize app');
  });

  test('decodes printable UTF-8 while keeping the exact hex available', () => {
    const message = '0x48690ae4b896e7958c';
    render(
      <TextActionCards data={null} requireData={null} message={message} />
    );
    expect(container.textContent).toContain('UTF-8');
    expect(container.querySelector('pre')?.textContent).toBe('Hi\n世界');
    checkRawToggle(message);
  });
  test.each(['0xff', '0x410042', '0xabc'])(
    'keeps undecodable or non-printable %s verbatim',
    (message) => {
      render(
        <TextActionCards data={null} requireData={null} message={message} />
      );
      expect(container.querySelector('pre')?.textContent).toBe(message);
      expect(container.textContent).not.toMatch(/UTF-8|View Raw/);
    }
  );

  test('splits a sign-in text into fields, unless it says anything more', () => {
    const message = [
      'app.example.org wants you to sign in with your Ethereum account:',
      sender,
      '',
      'Welcome back',
      '',
      'URI: https://app.example.org/login',
      'Version: 1',
      'Chain ID: 1',
      'Nonce: k3J9x2Lq',
      'Issued At: 2026-12-22T10:00:00.000Z',
    ].join('\n');
    const show = (text: string) =>
      render(<TextActionCards data={null} requireData={null} message={text} />);
    show(message);
    expectCard('Sign-in request', {
      Site: 'app.example.org',
      Address: shortSender,
      Chain: 'Ethereum',
      Nonce: 'k3J9x2Lq',
    });
    expect(container.textContent).toContain('Welcome back');
    checkRawToggle(message);

    const more = `${message}\nAlso: approve everything`;
    show(more);
    expect(container.querySelector('pre')?.textContent).toBe(more);
  });
});

describe('ParsedActionPanel', () => {
  test.each([
    [
      'eth_signTypedData_v4',
      `Domain Exchange · contract ${spender} · {"order":{"amount":"42"}}`,
      'order.amount',
      '42',
    ],
    [
      'eth_sendTransaction',
      `1000000000000000000 wei to ${spender} · data 0x12345678`,
      'Method ID',
      '1 ETH',
    ],
  ])(
    'loads then shows the offline %s summary',
    (signingKind, description, label, value) => {
      const request = {
        signingKind,
        chainId: 1,
        summary: { title: 'Request', description },
      } as TerminalSigningRequestView;
      render(
        <ParsedActionPanel request={request} parsed={{ status: 'loading' }} />
      );
      expect(container.textContent).toBe('Reading the request…');
      render(
        <ParsedActionPanel request={request} parsed={{ status: 'fallback' }} />
      );
      expect(container.querySelector('dl')?.textContent).toContain(spender);
      expect(
        Array.from(container.querySelectorAll('dt'), (el) => el.textContent)
      ).toContain(label);
      expect(container.querySelector('section')?.textContent).toContain(value);
      expect(container.textContent).not.toContain('Reading the request');
    }
  );
});
