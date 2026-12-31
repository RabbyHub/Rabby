/** @jest-environment node */
import {
  DEX_ENUM,
  getSpender,
  WrapTokenAddressMap,
} from '@rabby-wallet/rabby-swap';
import {
  DEFAULT_TERMINAL_ALLOWLIST,
  evaluateSigningPolicy,
  TerminalSigningService,
} from '@/background/service/terminalSigning';
import {
  validateSwap,
  approvalData,
} from '@/background/service/terminalSigning/swap';

const from = '0x1111111111111111111111111111111111111111';
const token = '0x2222222222222222222222222222222222222222';
const to = WrapTokenAddressMap.ETH;
const call = { chainId: 1, to, data: '0xd0e30db0', value: '0x1', nonce: 1 };
const base = {
  origin: 'rabby://terminal/trade',
  scope: 'internal',
  signingKind: 'eth_sendTransaction',
  accountRef: from,
  chainId: 1,
  signerKind: 'software',
  payload: call,
} as const;
const decision = (input: Parameters<typeof evaluateSigningPolicy>[0]) =>
  evaluateSigningPolicy(input, DEFAULT_TERMINAL_ALLOWLIST).decision;
const spender = getSpender(DEX_ENUM.ONEINCH, 'ETH')!;
const approve = {
  ...call,
  to: token,
  data: approvalData(spender, 1n),
  value: '0x0',
};
const submission = {
  chainId: 1,
  accountType: 'HD Key Tree',
  address: from,
  revision: '1',
  mev: false,
  expires: Date.now() + 10000,
  dexId: DEX_ENUM.WRAPTOKEN,
  pay: 'eth',
  receive: to,
  amount: '1',
  output: '1',
  slippage: '0',
  feeRate: '0',
  txs: [{ ...call, nonce: '0x1', from, gas: '0x10000', gasPrice: '0x10' }],
};

describe('Terminal Swap binary policy (dry run)', () => {
  it('allows only closed calls and finite approvals', () => {
    expect(decision(base)).toBe('eligible');
    expect(decision({ ...base, payload: approve })).toBe('eligible');
    for (const payload of [
      { ...call, to: from },
      { ...call, value: '0x0' },
      { ...call, data: call.data + '00' },
      { ...approve, data: approvalData(from, 1n) },
      { ...approve, data: approvalData(spender, 2n ** 256n - 1n) },
    ])
      expect(decision({ ...base, payload })).toBe('deny');
    expect(decision({ ...base, signerKind: 'hardware' })).toBe('deny');
    expect(decision({ ...base, action: 'approveAgent' })).toBe('deny');
    expect(
      decision({
        ...base,
        signingKind: 'personal_sign',
        payload: { chainId: 1, message: 'not a swap' },
      })
    ).toBe('deny');
  });
  it('binds the exact sequence and amounts before any approval', () => {
    expect(validateSwap(submission, 0n).txs).toHaveLength(1);
    for (const patch of [
      { mev: undefined },
      { txs: [] },
      { amount: '2' },
      { output: '2' },
      { chainId: 56 },
      { address: token },
      { pay: token },
      { receive: token },
      { dexId: DEX_ENUM.ONEINCH },
      { txs: [{ ...submission.txs[0], isSwap: true }] },
      { txs: [{ ...submission.txs[0], to: from }] },
      { txs: [{ ...submission.txs[0], gasPrice: '0x0' }] },
    ])
      expect(() => validateSwap({ ...submission, ...patch }, 0n)).toThrow();
  });
  it('invalidates a prepared revision across wallet and policy boundaries', () => {
    const service = new TerminalSigningService();
    const before = service.walletRevision;
    service.onSessionBoundary({ locked: true, accountRef: from, chainId: 1 });
    expect(service.walletRevision).not.toBe(before);
    const locked = service.walletRevision;
    service.updateAllowlist(service.getAllowlist());
    expect(service.walletRevision).not.toBe(locked);
  });
});
