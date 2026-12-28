/** @jest-environment node */
import {
  recoverTypedSignature,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';
import type { TypedMessage, MessageTypes } from '@metamask/eth-sig-util';
import { getBridgeRouter, getBridgeSpender } from '@rabby-wallet/rabby-bridge';
import { HyperliquidSDK, UserAbstraction } from '@rabby-wallet/hyperliquid-sdk';
import {
  canonicalizePerpsTypedData,
  createSerialAsyncQueue,
  DEFAULT_TERMINAL_ALLOWLIST,
  evaluateSigningPolicy,
  TerminalSigningService,
} from '@/background/service/terminalSigning';
import { createKeyringSoftwareExecutor } from '@/background/service/terminalSigning/keyringExecutor';
import type { KeyringSigningPayload } from '@/background/service/terminalSigning/keyringExecutor';
import { loadTerminalAllowlist } from '@/background/service/terminalSigning/allowlistStore';
import {
  ARB_USDC_TOKEN_ID,
  DELETE_AGENT_EMPTY_ADDRESS,
  HYPE_CORE_DEPOSIT_SELECTOR,
  HYPE_CORE_DEPOSIT_WALLET,
  HYPE_EVM_BRIDGE_ADDRESS_MAP,
  HYPE_USDC_TOKEN_ID,
  PERPS_BUILD_FEE_RECEIVE_ADDRESS,
  PERPS_SEND_ARB_USDC_ADDRESS,
} from '@/constant/perps';
import {
  formatPerpsCoin,
  getCoinDex,
  formatSpotState,
  getTotalCollateralBalance,
  formatUserAvailableBalance,
  calculateScaleOrdersWithSkew,
  encodeErc20ApproveData,
  encodeErc20TransferData,
  encodeHypeCoreDepositData,
  calcAmountFromPercentage,
  calLiquidationPrice,
  calcOrderCost,
  calcMaxTradeSize,
  formatPerpsPx,
  formatPerpsSz,
} from '@/ui/terminal/pages/Perps/utils';
import {
  useTerminalPerpsStore as store,
  frameBatch,
  mergeClearinghouseStates,
} from '@/ui/terminal/pages/Perps/store';

import {
  getTerminalPerpsSDK,
  getTerminalBboSDK,
} from '@/ui/terminal/pages/Perps/sdk';
import {
  loadFunding,
  reviewFunding,
  recheckFunding,
  amountIssue,
} from '@/ui/terminal/pages/Perps/tokenDeposit';
import { submitPerpsFunding } from '@/ui/terminal/pages/Perps/funding';
import { buildPerpsDepositTxs } from '@/ui/terminal/pages/Perps/hooks/useTerminalPerpsDepositWithdraw';
import { deriveTradingState } from '@/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import { validateDepositQuote } from '@/utils/deposit-bridge';

jest.mock('@/ui/utils', () => ({
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}));
jest.mock('@/utils/chain', () => ({
  findChain: ({ serverId }: { serverId: string }) =>
    ({
      arb: { id: 42161, nativeTokenAddress: 'arb' },
      hyper: { id: 999, nativeTokenAddress: 'hyper' },
      eth: { id: 1, enum: 'ETH', nativeTokenAddress: 'eth' },
    }[serverId]),
}));
jest.mock('@/utils/deposit-bridge', () => ({
  validateDepositQuote: jest.fn(),
}));
jest.mock('@/constant', () => ({
  CHAINS_ENUM: { ETH: 'ETH' },
  ETH_USDT_CONTRACT: '0xdac17f958d2ee523a2206206994597c13d831ec7',
  KEYRING_CLASS: {
    HARDWARE: {},
    PRIVATE_KEY: 'Simple Key Pair',
    MNEMONIC: 'HD Key Tree',
  },
}));
const self = '0x' + 'ab'.repeat(20);
const other = '0x' + 'de'.repeat(20);
const origin = 'rabby://terminal/perps';
const context = {
  origin,
  scope: 'internal',
  signerKind: 'software',
  accountRef: self,
} as const;
const allow = (actionTitle: string) => ({
  decision: 'eligible',
  riskLevel: 'none',
  allowlistMatch: 'matched',
  actionTitle,
});
const deny = { decision: 'deny', riskLevel: 'critical' };
const verifier = DELETE_AGENT_EMPTY_ADDRESS;
const primary = (kind: string) => 'HyperliquidTransaction:' + kind;
const chain = { hyperliquidChain: 'Mainnet' };
const agent = { source: 'a', connectionId: '0x' + '33'.repeat(32) };
function typed(
  primaryType: string,
  msg: unknown,
  chainId = 42161,
  domainName = 'HyperliquidSignTransaction',
  verifyingContract = verifier
) {
  return evaluateSigningPolicy(
    {
      ...context,
      chainId,
      signingKind: 'eth_signTypedData_v4',
      payload: {
        chainId,
        primaryType,
        domainName,
        verifyingContract,
        messageSummary: typeof msg === 'string' ? msg : JSON.stringify(msg),
      },
    },
    DEFAULT_TERMINAL_ALLOWLIST
  );
}
function tx(chainId: number, to: string, data: string, value = '0x0') {
  return evaluateSigningPolicy(
    {
      ...context,
      chainId,
      signingKind: 'eth_sendTransaction',
      payload: { chainId, to, data, value },
    },
    DEFAULT_TERMINAL_ALLOWLIST
  );
}

describe('terminal Perps policy v4', () => {
  it('preserves block rules during the v3 upgrade', async () => {
    const config = await loadTerminalAllowlist({
      get: async () => ({
        terminal_signing_allowlist_v1: {
          ...DEFAULT_TERMINAL_ALLOWLIST,
          policyVersion: 3,
          blockedAddresses: [other],
        },
      }),
      set: async () => undefined,
    });
    expect(config).toMatchObject({
      policyVersion: DEFAULT_TERMINAL_ALLOWLIST.policyVersion + 1,
      blockedAddresses: [other],
    });
  });
  it('binds L1 actions to Exchange, mainnet source and a bytes32 connection', () => {
    expect(typed('Agent', agent, 1337, 'Exchange')).toMatchObject(
      allow('Perps Order Action')
    );
    for (const message of [
      null,
      [],
      'bad json',
      { ...agent, source: 'b' },
      { ...agent, connectionId: '0x00' },
      { ...agent, connectionId: [agent.connectionId] },
    ])
      expect(typed('Agent', message, 1337, 'Exchange')).toMatchObject(deny);
    expect(typed('Agent', agent, 42161, 'Exchange')).toMatchObject(deny);
    expect(typed('Agent', agent, 1337)).toMatchObject(deny);
    expect(typed('Agent', agent, 1337, 'Exchange', other)).toMatchObject(deny);
    expect(
      typed(primary('ApproveAgent'), { ...chain, agentAddress: self })
    ).toMatchObject(deny);
    expect(
      evaluateSigningPolicy(
        {
          ...context,
          signerKind: 'hardware',
          chainId: 1337,
          signingKind: 'eth_signTypedData_v4',
          payload: {
            chainId: 1337,
            primaryType: 'Agent',
            domainName: 'Exchange',
            verifyingContract: verifier,
            messageSummary: JSON.stringify(agent),
          },
        },
        DEFAULT_TERMINAL_ALLOWLIST
      )
    ).toMatchObject(deny);
  });
  it('restricts builder, network, destination and account-mode changes', () => {
    const builder = { ...chain, builder: PERPS_BUILD_FEE_RECEIVE_ADDRESS };
    expect(typed(primary('ApproveBuilderFee'), builder)).toMatchObject(
      allow('Approve Perps Builder Fee')
    );
    for (const invalid of [
      { ...builder, builder: other },
      { ...builder, hyperliquidChain: 'Testnet' },
    ])
      expect(typed(primary('ApproveBuilderFee'), invalid)).toMatchObject(deny);
    expect(typed(primary('ApproveBuilderFee'), builder, 1337)).toMatchObject(
      deny
    );
    expect(
      typed(primary('ApproveBuilderFee'), builder, 42161, 'Exchange')
    ).toMatchObject(deny);
    for (const kind of ['Withdraw', 'SendAsset']) {
      expect(
        typed(primary(kind), { ...chain, destination: self.toUpperCase() })
      ).toMatchObject(
        allow(
          kind === 'Withdraw' ? 'Withdraw from Perps' : 'Transfer Perps Asset'
        )
      );
      for (const destination of [other, null, 42])
        expect(typed(primary(kind), { ...chain, destination })).toMatchObject(
          deny
        );
    }
    for (const destination of Object.values(HYPE_EVM_BRIDGE_ADDRESS_MAP)) {
      expect(
        typed(primary('SendAsset'), { ...chain, destination })
      ).toMatchObject(allow('Withdraw from Perps'));
      expect(
        typed(primary('Withdraw'), { ...chain, destination })
      ).toMatchObject(deny);
    }
    for (const abstraction of [
      'unifiedAccount',
      'portfolioMargin',
      'disabled',
    ]) {
      expect(
        typed(primary('UserSetAbstraction'), {
          ...chain,
          user: self,
          abstraction,
        })
      ).toMatchObject(allow('Switch Perps Account Mode'));
      expect(
        typed(primary('UserSetAbstraction'), {
          ...chain,
          user: other,
          abstraction,
        })
      ).toMatchObject(deny);
    }
    expect(
      typed(primary('UserSetAbstraction'), {
        ...chain,
        user: self,
        abstraction: 'unknown',
      })
    ).toMatchObject(deny);
  });
  it('binds Arbitrum USDC to its deposit address', () => {
    const data = encodeErc20TransferData(PERPS_SEND_ARB_USDC_ADDRESS, '42');
    expect(data).toBe(
      '0xa9059cbb' +
        PERPS_SEND_ARB_USDC_ADDRESS.slice(2).padStart(64, '0') +
        '2a'.padStart(64, '0')
    );
    expect(tx(42161, ARB_USDC_TOKEN_ID, data)).toMatchObject(
      allow('Deposit to Perps')
    );
    expect(tx(1, ARB_USDC_TOKEN_ID, data)).toMatchObject(deny);
    expect(tx(42161, other, data)).toMatchObject(deny);
    expect(
      tx(42161, ARB_USDC_TOKEN_ID, encodeErc20TransferData(other, 42))
    ).toMatchObject(deny);
  });
  it('checks Core deposit token, ABI length, value and selector', () => {
    const approval = encodeErc20ApproveData(HYPE_CORE_DEPOSIT_WALLET, 42);
    expect(approval.startsWith('0x095ea7b3')).toBe(true);
    expect(tx(999, HYPE_USDC_TOKEN_ID, approval)).toMatchObject(
      allow('Token Approval')
    );
    expect(tx(999, other, approval)).toMatchObject(deny);
    expect(tx(42161, HYPE_USDC_TOKEN_ID, approval)).toMatchObject(deny);
    const core = encodeHypeCoreDepositData(42);
    expect(core).toBe(
      HYPE_CORE_DEPOSIT_SELECTOR + '2a'.padStart(64, '0') + '0'.repeat(64)
    );
    expect(tx(999, HYPE_CORE_DEPOSIT_WALLET, core)).toMatchObject(
      allow('Deposit to Perps')
    );
    expect(tx(999, HYPE_CORE_DEPOSIT_WALLET, core, '1')).toMatchObject(deny);
    expect(tx(1, HYPE_CORE_DEPOSIT_WALLET, core)).toMatchObject(deny);
    for (const data of [
      core + '00',
      core.slice(0, -2),
      '0xeeeeeeee' + core.slice(10),
      HYPE_CORE_DEPOSIT_SELECTOR + '0'.repeat(64) + '0'.repeat(64),
      HYPE_CORE_DEPOSIT_SELECTOR +
        '2a'.padStart(64, '0') +
        '1'.padStart(64, '0'),
    ])
      expect(tx(999, HYPE_CORE_DEPOSIT_WALLET, data)).toMatchObject(deny);
  });
  it.each(['relay', 'across', 'lifi', 'mayan'] as const)(
    'restricts %s approvals and routers',
    (agg) => {
      const spender = getBridgeSpender(agg, 'ETH')!;
      const router = getBridgeRouter(agg, 'ETH')!;
      expect(tx(1, other, encodeErc20ApproveData(spender, 42))).toMatchObject(
        allow('Token Approval')
      );
      expect(tx(1, other, encodeErc20ApproveData(spender, 0))).toMatchObject(
        allow('Revoke Token Approval')
      );
      expect(
        tx(
          1,
          other,
          encodeErc20ApproveData(spender, ((1n << 256n) - 1n).toString())
        )
      ).toMatchObject(deny);
      expect(tx(1, router, '0x12345678')).toMatchObject(
        allow('Bridge to Perps')
      );
      expect(tx(1, other, '0x12345678')).toMatchObject(deny);
      expect(tx(1, other, encodeErc20ApproveData(other, 42))).toMatchObject(
        deny
      );
    }
  );
});

describe('Perps V4 signing boundary', () => {
  const sdk = new HyperliquidSDK({ masterAddress: self, isTestnet: false });
  const exchange = sdk.exchange!;
  const prepared = exchange.prepareApproveBuilderFee({
    builder: PERPS_BUILD_FEE_RECEIVE_ADDRESS,
  });
  it.each([
    prepared,
    exchange.prepareSendAsset({
      destination: self,
      amount: '1',
      token: 'USDC',
    }),
    exchange.prepareWithdraw({ destination: self, amount: '1' }),
    exchange.prepareUserSetAbstraction({
      user: self,
      abstraction: UserAbstraction.UNIFIED_ACCOUNT,
    }),
  ])('projects $primaryType without mutating SDK action', (input) => {
    const data = { ...input, domain: { ...input.domain, extra: 'strip' } };
    const before = JSON.stringify(data);
    const { canonical, chainId } = canonicalizePerpsTypedData(data);
    expect(chainId).toBe(42161);
    expect(canonical.domain).not.toHaveProperty('extra');
    expect(canonical.message).not.toHaveProperty('signatureChainId');
    expect(canonical.message).not.toHaveProperty('type');
    expect(canonical.types).toEqual(input.types);
    expect(JSON.stringify(data)).toBe(before);
    expect(typed(canonical.primaryType, canonical.message).decision).toBe(
      'eligible'
    );
  });
  it('rejects malformed envelopes, hidden grants and dangerous keys', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      expect(() =>
        canonicalizePerpsTypedData({
          ...prepared,
          message: { ...prepared.message, [key]: true },
        })
      ).toThrow();
      expect(() =>
        canonicalizePerpsTypedData({
          ...prepared,
          types: { ...prepared.types, Unused: [{ name: key, type: 'string' }] },
        })
      ).toThrow();
    }
    for (const bad of [
      null,
      [],
      {},
      { ...prepared, message: null },
      { ...prepared, domain: [] },
      { ...prepared, message: { ...prepared.message, type: 'approveAgent' } },
    ])
      expect(() => canonicalizePerpsTypedData(bad)).toThrow();
  });
  it.each([prepared, exchange.prepareSetReferrer('RABBYWALLET').typedData])(
    'verifies canonical $primaryType against a mock keyring signature',
    async (input) => {
      const { canonical, chainId } = canonicalizePerpsTypedData(input);
      const signature =
        '0x' + '1'.padStart(64, '0') + '2'.padStart(64, '0') + '1c';
      const accountRef = recoverTypedSignature({
        data: canonical as TypedMessage<MessageTypes>,
        version: SignTypedDataVersion.V4,
        signature,
      });
      const signingKind = 'eth_signTypedData_v4';
      const payload = {
        chainId,
        domainName: String(canonical.domain.name),
        primaryType: canonical.primaryType,
        verifyingContract: verifier,
        messageSummary: JSON.stringify(canonical.message),
      };
      const verified = jest.fn();

      const service = new TerminalSigningService(
        createKeyringSoftwareExecutor({
          keyringService: {
            isUnlocked: () => true,
            getKeyringForAccount: jest
              .fn()
              .mockResolvedValue({ type: 'Simple Key Pair' }),
            signTypedMessage: jest.fn().mockResolvedValue(signature),
            signTransaction: jest.fn(),
            signPersonalMessage: jest.fn(),
          },
          resolvePayload: () => record,
          onVerifiedSignature: verified,
        })
      );
      const request = service.submitRequest({
        ...context,
        accountRef,
        chainId,
        signingKind,
        payload,
        approvalComponent: 'Inline',
      });
      const record: KeyringSigningPayload = {
        requestId: request.requestId,
        revision: request.revision,
        signingKind,
        payload,
        accountRef,
        keyringType: 'Simple Key Pair',
        typedDataJson: JSON.stringify(canonical),
      };
      await service.decideApproval(request.activeApproval!, 'confirm');
      expect(verified).toHaveBeenCalledWith(signature);
      expect(service.getRequest(request.requestId)?.status).toBe('signed');
    }
  );
  it('runs FIFO after rejection and invalidates waiting work on lock/unlock', async () => {
    const enqueue = createSerialAsyncQueue();
    const events: number[] = [];
    const service = new TerminalSigningService();
    const check = service.captureWalletSession();
    const first = enqueue(async () => {
      events.push(1);
      await Promise.resolve();
      events.push(2);
      throw Error('failed');
    });
    const second = enqueue(async () => {
      events.push(3);
      return 42;
    });
    service.onSessionBoundary({ locked: true, chainId: 1, accountRef: self });
    service.onSessionBoundary({ locked: false, chainId: 1, accountRef: self });
    await expect(first).rejects.toThrow('failed');
    await expect(second).resolves.toBe(42);
    expect(events).toEqual([1, 2, 3]);
    expect(check).toThrow('session changed');
  });
});

describe('isolated terminal Perps calculations', () => {
  it('keeps main DEX and HIP-3 separate', () => {
    expect(getCoinDex('ETH')).toBe('');
    expect(getCoinDex('xyz:BRENTOIL')).toBe('xyz');
    expect(formatPerpsCoin('xyz:BRENTOIL')).toBe('BRENTOIL');
    const summary = {
      accountValue: '1.25',
      totalMarginUsed: '1',
      totalRawUsd: '2',
      totalNtlPos: '4',
    };
    const state = {
      assetPositions: [],
      time: 2,
      withdrawable: '0.25',
      crossMaintenanceMarginUsed: '0.1',
      marginSummary: summary,
      crossMarginSummary: summary,
    };
    expect(
      mergeClearinghouseStates({ xyz: state, '': { ...state, time: 4 } })
    ).toMatchObject({
      time: 4,
      withdrawable: '0.5',
      marginSummary: { accountValue: '2.5' },
      crossMaintenanceMarginUsed: '0.2',
    });
  });
  it('uses only settlement stablecoins for unified equity and USDC for available', () => {
    const balances = ['USDC', 'USDT0', 'USDH', 'USDE', 'HYPE'].map(
      (coin, i) => ({
        coin,
        token: [0, 268, 360, 235, 150][i],
        total: '10',
        hold: '1',
        entryNtl: '0',
      })
    );
    const state = formatSpotState({ balances });
    expect(getTotalCollateralBalance(state)).toBe('40');
    expect(state.availableToTrade).toBe('36');
    expect(formatUserAvailableBalance('unifiedAccount', state)).toBe(9);
    expect(state.balancesMap.HYPE.available).toBe('9');
  });
  it('rounds lots down, preserves integer prices and allocates skew without oversizing', () => {
    expect(formatPerpsPx('123456.9', 2)).toBe('123456');
    expect(formatPerpsPx('0.0946168', 0)).toBe('0.094616');
    expect(formatPerpsSz('1.239', 2)).toBe('1.23');
    expect(calcAmountFromPercentage(50, '1.27', 2)).toBe('0.63');
    expect(calcOrderCost(3, 100, 5, 2)).toBe(20);
    expect(calcMaxTradeSize(20, 5, 100, 2)).toBe('1');
    expect(calLiquidationPrice(100, 1, 'Long', 1, 100, 10)).toBe(0);
    const p = {
      coin: 'BTC',
      szDecimals: 2,
      isBuy: true,
      totalSize: '6',
      startPrice: '100',
      endPrice: '200',
      numGrids: 3,
      sizeSkew: 3,
    };
    const orders = calculateScaleOrdersWithSkew(p);
    expect(orders.map((o) => o.sz)).toEqual(['1.00', '2.00', '3.00']);
    expect(orders.map((o) => o.limitPx)).toEqual(['100', '150', '200']);
    expect(() => calculateScaleOrdersWithSkew({ ...p, numGrids: 0 })).toThrow();
  });
  it('coalesces updates per frame and drops late callbacks after disposal', () => {
    const frames: FrameRequestCallback[] = [];
    const raf = global.requestAnimationFrame;
    const cancel = global.cancelAnimationFrame;
    global.requestAnimationFrame = (cb) => frames.push(cb);
    global.cancelAnimationFrame = jest.fn();
    try {
      const commit = jest.fn();
      const batch = frameBatch(commit);
      for (let i = 0; i < 100; i++)
        batch.push((s) => ({ percentage: s.percentage + 1 }));
      expect(frames).toHaveLength(1);
      frames[0](0);
      expect(commit).toHaveBeenCalledWith({ percentage: 100 });
      batch.push(() => ({ percentage: 0 }));
      batch.dispose();
      frames[1](1);
      expect(commit).toHaveBeenCalledTimes(1);
    } finally {
      global.requestAnimationFrame = raf;
      global.cancelAnimationFrame = cancel;
    }
  });
});

describe('terminal Perps integration without live signers', () => {
  const account = { address: self, type: 'Simple Key Pair', brandName: 'test' };
  afterEach(() => {
    store.getState().dispose();
    jest.restoreAllMocks();
  });
  it('invalidates the Perps FIFO and pending request on a local account switch', () => {
    const service = new TerminalSigningService();
    const check = service.captureWalletSession();
    const request = service.submitRequest({
      ...context,
      chainId: 1337,
      signingKind: 'eth_signTypedData_v4',
      approvalComponent: 'Inline',
      payload: {
        chainId: 1337,
        domainName: 'Exchange',
        primaryType: 'Agent',
        verifyingContract: verifier,
        messageSummary: JSON.stringify(agent),
      },
    });
    expect(request.activeApproval).toBeDefined();
    service.onPerpsAccountChange();
    expect(check).toThrow('session changed');
    expect(service.getRequest(request.requestId)?.status).toBe('expired');
  });
  it('drops a stale market response, keeps the original HIP-3 name and respects directional limits', async () => {
    const tokens = [
      {
        name: 'xyz:BRENTOIL',
        token_id: 0,
        dex_id: 'xyz',
        display_name: 'Brent',
      },
    ];
    const wallet = ({
      openapi: { getPerpTopTokenListV3: jest.fn().mockResolvedValue(tokens) },
    } as unknown) as WalletControllerType;
    const start = () => {
      store.getState().switchAccount(wallet, account);
      const sdk = getTerminalPerpsSDK();
      const meta = (name: string) => ({
        universe: [{ name, szDecimals: 2, marginTableId: 0, maxLeverage: 5 }],
        collateralToken: 0,
        marginTables: [],
      });
      jest
        .spyOn(sdk.info, 'getPerpsAllMetas')
        .mockResolvedValue([meta('BTC'), meta('xyz:BRENTOIL')]);
      jest
        .spyOn(sdk.info, 'getPerpDexs')
        .mockResolvedValue([null, { name: 'xyz' }] as Awaited<
          ReturnType<typeof sdk.info.getPerpDexs>
        >);
      return store.getState().fetchMarketData(wallet);
    };
    const first = start();
    const old = getTerminalPerpsSDK();
    expect(old).not.toBe(getTerminalBboSDK());
    store.getState().switchAccount(wallet, {
      ...account,
      address: other,
      type: 'Ledger Hardware',
    });
    await first;
    expect(store.getState().marketData).toEqual([]);
    expect(store.getState().isLogin).toBe(false);
    expect(getTerminalPerpsSDK()).not.toBe(old);
    await start();
    expect(store.getState().dexList).toEqual(['', 'xyz']);
    expect(store.getState().marketDataMap['xyz:BRENTOIL']).toMatchObject({
      displayName: 'Brent',
      dexId: 'xyz',
    });
    const data = {
      coin: 'BTC',
      markPx: '100',
      user: self,
      availableToTrade: ['20', '40'] as [string, string],
      leverage: { value: 5, type: 'isolated' as const },
      maxTradeSzs: ['1', '2'] as [string, string],
    };
    store.setState({
      wsActiveAssetData: data,
      percentage: 50,
      positionSize: { amount: '', notionalValue: '', inputSource: 'slider' },
    });
    store.getState().setForm({ orderType: 'limit', limitPrice: '100' });
    const sides = deriveTradingState(store.getState());
    expect(sides.buyInfo).toMatchObject({ size: '0.5', cost: 10 });
    expect(sides.sellInfo).toMatchObject({ size: '1', cost: 20 });
  });
  it('builds exact USDC approval amounts for the selected account and skips sufficient allowances', async () => {
    const getERC20Allowance = jest
      .fn()
      .mockResolvedValueOnce('1')
      .mockResolvedValueOnce('10000000');
    const wallet = ({ getERC20Allowance } as unknown) as WalletControllerType;
    const hyper = {
      id: HYPE_USDC_TOKEN_ID,
      chain: 'hyper',
      decimals: 6,
      price: 1,
    };
    const first = await buildPerpsDepositTxs(wallet, account, hyper, '5.01');
    expect(getERC20Allowance).toHaveBeenCalledWith(
      'hyper',
      hyper.id,
      HYPE_CORE_DEPOSIT_WALLET,
      account
    );
    expect(first.txs.map((t) => t.data)).toEqual([
      encodeErc20ApproveData(HYPE_CORE_DEPOSIT_WALLET, '5010000'),
      encodeHypeCoreDepositData('5010000'),
    ]);
    expect(
      (await buildPerpsDepositTxs(wallet, account, hyper, '5.01')).txs
    ).toEqual(first.txs.slice(1));
    const arb = { ...hyper, chain: 'arb', id: ARB_USDC_TOKEN_ID };
    expect(
      (await buildPerpsDepositTxs(wallet, account, arb, '10')).txs
    ).toEqual([
      {
        from: self,
        chainId: 42161,
        to: arb.id,
        data: encodeErc20TransferData(PERPS_SEND_ARB_USDC_ADDRESS, '10000000'),
        value: '0x0',
      },
    ]);
  });
  it('validates bridge quotes before reading allowances and resets nonzero Ethereum USDT allowances', async () => {
    const token = {
      chain: 'eth',
      id: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      decimals: 6,
      price: 1,
    };
    const spender = getBridgeSpender('relay', 'ETH')!;
    const quote = {
      tx: {
        from: self,
        chainId: 1,
        to: getBridgeRouter('relay', 'ETH'),
        data: '0x12345678',
        value: '0x0',
      },
      to_token_amount: 19,
      approve_contract_id: spender,
    };
    const getERC20Allowance = jest.fn().mockResolvedValue('1');
    const wallet = ({
      openapi: { getPerpBridgeQuote: jest.fn().mockResolvedValue(quote) },
      getERC20Allowance,
    } as unknown) as WalletControllerType;
    jest.mocked(validateDepositQuote).mockImplementationOnce(() => {
      throw Error('Invalid quote');
    });
    await expect(
      buildPerpsDepositTxs(wallet, account, token, '20')
    ).rejects.toThrow('Invalid quote');
    expect(getERC20Allowance).not.toHaveBeenCalled();
    jest.mocked(validateDepositQuote).mockReturnValueOnce({
      pass: true,
      routerPass: true,
      fromPass: true,
      toPass: true,
      receiverPass: true,
      unverifiedFields: [],
      errors: [],
    });
    const { txs } = await buildPerpsDepositTxs(wallet, account, token, '20');
    expect(txs.map((t) => t.data)).toEqual([
      encodeErc20ApproveData(spender, 0),
      encodeErc20ApproveData(spender, '20000000'),
      quote.tx.data,
    ]);
  });
});

describe('asset token Perps deposit without a trading session', () => {
  const account = { address: self, type: 'Simple Key Pair', brandName: 'test' };
  function fixture() {
    const revision = jest.fn().mockResolvedValue('boot:1');
    const selected = jest.fn().mockResolvedValue(null);
    const allowance = jest.fn().mockResolvedValue('0');
    const submit = jest.fn().mockResolvedValue(['hash']);
    const support = jest.fn().mockResolvedValue({ success: true });
    const wallet = ({
      getTerminalFundingRevision: revision,
      getPerpsCurrentAccount: selected,
      getERC20Allowance: allowance,
      submitPerpsDepositTxs: submit,
      gasMarketV2: async () => [{ level: 'normal', price: 1000000000 }],
      openapi: {
        getPerpsBridgeIsSupportToken: support,
        getToken: async (_: string, chain: string, id: string) => ({
          chain,
          id,
          decimals: id === chain ? 18 : 6,
          price: 1,
          raw_amount_hex_str: id === chain ? '0xde0b6b3a7640000' : '0x989680',
        }),
      },
    } as unknown) as WalletControllerType;
    return { wallet, revision, selected, allowance, submit, support };
  }
  it('loads exact balances and binds direct USDC to one terminal batch', async () => {
    const { wallet, submit, support } = fixture();
    const f = await loadFunding(wallet, account, 'arb', ARB_USDC_TOKEN_ID);
    expect(f.max.toFixed()).toBe('10');
    expect(amountIssue(f, '4.999999')).toBe('minimumUSDC');
    expect(amountIssue(f, '5.0000001')).toBe('invalid');
    expect(amountIssue(f, '11')).toBe('insufficient');
    expect(amountIssue({ ...f, gasBalance: f.gas.minus(0.00001) }, '6')).toBe(
      'gas'
    );
    await expect(
      reviewFunding(wallet, account, { ...f, nativePrice: 20000 }, '6')
    ).rejects.toThrow('highGas');
    const r = await reviewFunding(wallet, account, f, '6');
    await recheckFunding(wallet, account, r);
    const ctx = { revision: r.revision, expires: r.expires };
    await submitPerpsFunding(wallet, account, r.prepared, ctx);
    expect(submit).toHaveBeenCalledWith({
      account,
      txs: r.prepared.txs,
      assetContext: ctx,
      useTerminalSigning: true,
    });
    expect(support).not.toHaveBeenCalled();
  });
  it('reserves native gas and rejects unsupported routes and account mismatches', async () => {
    const { wallet, support, selected } = fixture();
    const f = await loadFunding(wallet, account, 'eth', 'eth');
    expect(f.max.toFixed()).toBe('0.999');
    expect(amountIssue(f, '1')).toBe('gas');
    support.mockResolvedValueOnce({ success: false });
    await expect(loadFunding(wallet, account, 'eth', 'eth')).rejects.toThrow(
      'unsupported'
    );
    selected.mockResolvedValueOnce({ ...account, address: other });
    await expect(
      loadFunding(wallet, account, 'arb', ARB_USDC_TOKEN_ID)
    ).rejects.toThrow('mismatch');
    await expect(
      loadFunding(
        wallet,
        { ...account, type: 'Watch Address' },
        'arb',
        ARB_USDC_TOKEN_ID
      )
    ).rejects.toThrow('account');
  });
  it('expires on allowance changes, elapsed time or a wallet revision change', async () => {
    const { wallet, revision, allowance, submit } = fixture();
    const f = await loadFunding(wallet, account, 'hyper', HYPE_USDC_TOKEN_ID);
    const r = await reviewFunding(wallet, account, f, '5');
    expect(r.prepared.txs).toHaveLength(2);
    allowance.mockResolvedValueOnce('5000000');
    await expect(recheckFunding(wallet, account, r)).rejects.toThrow('expired');
    await expect(
      recheckFunding(wallet, account, { ...r, expires: Date.now() })
    ).rejects.toThrow('expired');
    revision.mockResolvedValue('boot:2');
    await expect(recheckFunding(wallet, account, r)).rejects.toThrow('expired');
    expect(submit).not.toHaveBeenCalled();
  });
});
