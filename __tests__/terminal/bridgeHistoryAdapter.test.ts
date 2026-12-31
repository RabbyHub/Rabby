import type {
  BridgeHistory,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import type { TxHistoryItemRow } from '@/db/schema/history';
import {
  buildTerminalHistoryRows,
  getBridgeDisplayPresentation,
  getHistoryRowTimestamp,
} from '@/ui/terminal/pages/Assets/components/History/bridgeHistoryAdapter';

jest.mock('@/ui/utils', () => ({
  isSameAddress: (a: string, b: string) =>
    Boolean(a && b && a.toLowerCase() === b.toLowerCase()),
}));

const OWNER = '0x71c46b0107eaf2c7910f97c12173702322ff93e2';

const makeToken = (overrides: Partial<TokenItem> = {}): TokenItem => ({
  id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  chain: 'eth',
  name: 'USD Coin',
  symbol: 'USDC',
  display_symbol: 'USDC',
  optimized_symbol: 'USDC',
  decimals: 6,
  logo_url: 'https://example.com/usdc.png',
  protocol_id: '',
  price: 1,
  is_verified: true,
  is_core: true,
  is_wallet: true,
  time_at: 1_700_000_000,
  amount: 25,
  ...overrides,
});

const makeTx = (
  overrides: Partial<TxHistoryItemRow> = {}
): TxHistoryItemRow => {
  const chain = overrides.chain || 'eth';
  const id = overrides.id || '0xfromtx';
  return {
    owner_addr: OWNER,
    _id: `${OWNER}:${chain}:${id}`,
    _updated_at: 1_700_000_100,
    id,
    chain,
    cate_id: null,
    time_at: 1_700_000_000,
    is_scam: false,
    other_addr: '0xbridgecontract',
    project_id: 'across',
    sends: [],
    receives: [],
    token_approve: null,
    debt_liquidated: null,
    tx: {
      eth_gas_fee: 0.0012,
      from_addr: OWNER,
      message: null,
      name: 'depositV3',
      params: [],
      status: 1,
      to_addr: '0xbridgecontract',
      usd_gas_fee: 3.1,
      value: 0,
    },
    ...overrides,
  };
};

const makeBridge = (overrides: Partial<BridgeHistory> = {}): BridgeHistory => ({
  aggregator: {
    id: 'lifi',
    name: 'LI.FI',
    logo_url: 'https://example.com/lifi.png',
    bridge_list: [],
  },
  bridge: {
    id: 'across',
    name: 'Across',
    logo_url: 'https://example.com/across.png',
  },
  from_token: makeToken({ chain: 'eth', symbol: 'USDC' }),
  to_token: makeToken({
    chain: 'arb',
    id: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
    symbol: 'USDC',
  }),
  to_actual_token: makeToken({
    chain: 'arb',
    id: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
    symbol: 'USDC',
  }),
  quote: {
    pay_token_amount: 25,
    receive_token_amount: 24.95,
  },
  actual: {
    pay_token_amount: 25,
    receive_token_amount: 24.96,
  },
  detail_url: 'https://scan.li.fi/tx/0xfromtx',
  status: 'completed',
  create_at: 1_700_000_000,
  from_tx: {
    tx_id: '0xfromtx',
    chain_id: 'eth',
    status: 'success',
    time_at: 1_700_000_005,
  },
  to_tx: {
    tx_id: '0xtotx',
  },
  from_gas: {
    native_token: makeToken({
      chain: 'eth',
      symbol: 'ETH',
      display_symbol: 'ETH',
      optimized_symbol: 'ETH',
    }),
    gas_amount: 0.0015,
    usd_gas_fee: 4.2,
    gas_price: 20,
  },
  ...overrides,
});

describe('bridgeHistoryAdapter', () => {
  it('merges source and destination txs into a single bridge row anchored on destination tx', () => {
    const destTx = makeTx({
      chain: 'arb',
      id: '0xtotx',
      cate_id: 'receive',
      time_at: 1_700_000_120,
    });
    const sourceTx = makeTx({
      chain: 'eth',
      id: '0xfromtx',
      time_at: 1_700_000_000,
    });
    const normalTx = makeTx({
      chain: 'base',
      id: '0xnormal',
      cate_id: 'send',
      time_at: 1_699_999_000,
    });
    const bridge = makeBridge();

    const { rows } = buildTerminalHistoryRows(
      [destTx, sourceTx, normalTx],
      [bridge]
    );

    expect(rows).toHaveLength(2);
    expect(rows[0].kind).toBe('bridge');
    expect(rows[1].kind).toBe('tx');
    if (rows[0].kind !== 'bridge') {
      throw new Error('Expected bridge row');
    }
    expect(rows[0].anchorTx?.id).toBe('0xtotx');
    expect(rows[0].sourceTx?.id).toBe('0xfromtx');
    expect(getHistoryRowTimestamp(rows[0])).toBe(1_700_000_120);

    const info = getBridgeDisplayPresentation(rows[0]);
    expect(info.statusKind).toBe('completed');
    expect(info.fromChainId).toBe('eth');
    expect(info.toChainId).toBe('arb');
    expect(info.payAmount).toBe(25);
    expect(info.receiveAmount).toBe(24.96);
    expect(info.receiveApprox).toBe(false);
    expect(info.reviewTarget).toEqual({ chain: 'eth', txId: '0xfromtx' });
    expect(info.gasFee).toEqual({ amount: 0.0015, usdFee: 4.2, symbol: 'ETH' });
  });

  it('upgrades destination-chain filtered list using allItems to preserve sourceTx metadata', () => {
    const destTx = makeTx({
      chain: 'arb',
      id: '0xtotx',
      cate_id: 'receive',
      time_at: 1_700_000_120,
      tx: {
        eth_gas_fee: 0,
        from_addr: '0xrelayer',
        message: null,
        name: 'fillRelay',
        params: [],
        status: 1,
        to_addr: OWNER,
        usd_gas_fee: 0,
        value: 0,
      },
    });
    const sourceTx = makeTx({
      chain: 'eth',
      id: '0xfromtx',
      time_at: 1_700_000_000,
    });
    const bridge = makeBridge();

    const { rows } = buildTerminalHistoryRows(
      [destTx],
      [bridge],
      [destTx, sourceTx]
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('bridge');
    if (rows[0].kind !== 'bridge') {
      throw new Error('Expected bridge row');
    }
    const info = getBridgeDisplayPresentation(rows[0]);
    expect(info.initiatorAddr).toBe(OWNER);
    expect(info.reviewTarget).toEqual({ chain: 'eth', txId: '0xfromtx' });
  });

  it('replaces source tx in-place with approximate receive amount while pending', () => {
    const sourceTx = makeTx({
      chain: 'eth',
      id: '0xfromtx',
      time_at: 1_700_000_000,
    });
    const bridge = makeBridge({
      status: 'pending',
      to_tx: {},
      to_actual_token: makeToken({ id: '', chain: '' }),
      actual: { pay_token_amount: 25, receive_token_amount: 0 },
    });

    const { rows } = buildTerminalHistoryRows([sourceTx], [bridge]);
    expect(rows).toHaveLength(1);
    if (rows[0].kind !== 'bridge') {
      throw new Error('Expected bridge row');
    }
    const info = getBridgeDisplayPresentation(rows[0]);
    expect(info.statusKind).toBe('pending');
    expect(info.hasSent).toBe(true);
    expect(info.hasReceived).toBe(true);
    expect(info.receiveApprox).toBe(true);
    expect(info.receiveAmount).toBe(24.95);
    expect(info.toTxId).toBe('');
  });

  it('marks failed bridge without refund as failed and omits receive flow', () => {
    const sourceTx = makeTx({
      chain: 'eth',
      id: '0xfromtx',
    });
    const bridge = makeBridge({
      status: 'failed',
      to_tx: {},
      to_actual_token: makeToken({ id: '', chain: '' }),
      actual: { pay_token_amount: 25, receive_token_amount: 0 },
    });

    const { rows } = buildTerminalHistoryRows([sourceTx], [bridge]);
    if (rows[0].kind !== 'bridge') {
      throw new Error('Expected bridge row');
    }
    const info = getBridgeDisplayPresentation(rows[0]);
    expect(info.statusKind).toBe('failed');
    expect(info.isFailed).toBe(true);
    expect(info.hasSent).toBe(true);
    expect(info.hasReceived).toBe(false);
  });

  it('marks refunded bridge as refunded with refund token flow', () => {
    const sourceTx = makeTx({
      chain: 'eth',
      id: '0xfromtx',
    });
    const bridge = makeBridge({
      status: 'failed',
      to_tx: { tx_id: '0xrefundtx' },
      to_actual_token: makeToken({ chain: 'eth', symbol: 'USDC' }),
      actual: { pay_token_amount: 25, receive_token_amount: 24.9 },
    });

    const { rows } = buildTerminalHistoryRows([sourceTx], [bridge]);
    if (rows[0].kind !== 'bridge') {
      throw new Error('Expected bridge row');
    }
    const info = getBridgeDisplayPresentation(rows[0]);
    expect(info.statusKind).toBe('refunded');
    expect(info.isFailed).toBe(false);
    expect(info.hasSent).toBe(true);
    expect(info.hasReceived).toBe(true);
    expect(info.receiveAmount).toBe(24.9);
  });
});
