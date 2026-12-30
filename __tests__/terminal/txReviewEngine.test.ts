import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import type { TFunction } from 'i18next';
import type { TxHistoryItemRow } from '@/db/schema/history';
import {
  answerHistoryTxQuestion,
  buildHistoryVerdictSummary,
  computeHistoryVerdict,
  evaluateHistoryTxChecks,
  getSuggestedHistoryQuestions,
} from '@/ui/terminal/pages/Assets/txReview/txReviewEngine';
import type { HistoryReviewContext } from '@/ui/terminal/pages/Assets/txReview/txReviewEngine';

const createTranslator = (): TFunction =>
  (((key: string, params?: Record<string, unknown>) => {
    if (!params) return key;
    const serialized = Object.entries(params)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(',');
    return `${key}(${serialized})`;
  }) as unknown) as TFunction;

const makeToken = (id: string, symbol: string, price: number): TokenItem => ({
  id,
  chain: 'eth',
  name: symbol,
  symbol,
  display_symbol: symbol,
  optimized_symbol: symbol,
  decimals: 18,
  logo_url: '',
  protocol_id: '',
  price,
  is_verified: true,
  is_core: true,
  is_wallet: true,
  time_at: 0,
  amount: 0,
});

const baseContext = (
  overrides?: Partial<HistoryReviewContext>
): HistoryReviewContext => ({
  chainName: 'Ethereum',
  chainEnum: 'ETH',
  nativeSymbol: 'ETH',
  trustedAddresses: new Set(['0xtrusted0000000000000000000000000000000001']),
  resolveAlias: (addr) =>
    addr?.toLowerCase() === '0xtrusted0000000000000000000000000000000001'
      ? 'Main Vault'
      : '',
  ...overrides,
});

const createTx = (overrides?: Partial<TxHistoryItemRow>): TxHistoryItemRow => ({
  _id: '0xuser:eth:0xtx1',
  _updated_at: 1735520000,
  owner_addr: '0xuser000000000000000000000000000000000001',
  chain: 'eth',
  id: '0xtx1',
  time_at: 1735520000,
  cate_id: 'swap',
  is_scam: false,
  is_small_tx: false,
  other_addr: '0xrouter0000000000000000000000000000000001',
  project_id: 'uniswap3',
  project_item: {
    id: 'uniswap3',
    chain: 'eth',
    name: 'Uniswap V3',
    logo_url: '',
  },
  sends: [
    {
      token_id: '0xusdc',
      amount: 100,
      to_addr: '0xrouter0000000000000000000000000000000001',
      token: makeToken('0xusdc', 'USDC', 1),
    },
  ],
  receives: [
    {
      token_id: 'eth',
      amount: 0.05,
      from_addr: '0xrouter0000000000000000000000000000000001',
      token: makeToken('eth', 'ETH', 2000),
    },
  ],
  token_approve: null,
  debt_liquidated: null,
  tx: {
    name: 'swap',
    status: 1,
    from_addr: '0xuser000000000000000000000000000000000001',
    to_addr: '0xrouter0000000000000000000000000000000001',
    eth_gas_fee: 0.0012,
    usd_gas_fee: 3.5,
    params: [],
    value: 0,
    message: null,
  },
  ...overrides,
});

describe('txReviewEngine', () => {
  const t = createTranslator();

  it('produces ok verdict for a normal confirmed swap with recognized protocol', () => {
    const tx = createTx();
    const ctx = baseContext();
    const checks = evaluateHistoryTxChecks(tx, ctx, t);

    expect(computeHistoryVerdict(checks)).toBe('ok');
    expect(checks.find((c) => c.id === 'status')?.level).toBe('ok');
    expect(checks.find((c) => c.id === 'scam')?.level).toBe('ok');
    expect(checks.find((c) => c.id === 'counterparty')?.result).toContain(
      'name=Uniswap V3'
    );
    expect(checks.find((c) => c.id === 'gas')?.level).toBe('ok');

    const summary = buildHistoryVerdictSummary(checks, tx, ctx, t);
    expect(summary).toContain('summaryOkFlows');
    expect(summary).toContain('+0.05 ETH');
    expect(summary).toContain('-100 USDC');
  });

  it('flags scam transaction as danger and prioritizes scam suggestion', () => {
    const tx = createTx({
      is_scam: true,
      project_item: undefined,
      project_id: null,
    });
    const ctx = baseContext();
    const checks = evaluateHistoryTxChecks(tx, ctx, t);

    expect(computeHistoryVerdict(checks)).toBe('danger');
    expect(checks.find((c) => c.id === 'scam')?.level).toBe('danger');
    expect(checks.find((c) => c.id === 'counterparty')?.level).toBe('unknown');

    const summary = buildHistoryVerdictSummary(checks, tx, ctx, t);
    expect(summary).toContain('summaryDanger');

    const suggestions = getSuggestedHistoryQuestions(tx, checks, []);
    expect(suggestions).toContain('scam');

    const answer = answerHistoryTxQuestion(
      '为什么这是钓鱼交易？',
      undefined,
      tx,
      checks,
      ctx,
      t
    );
    expect(answer.text).toContain('answer.scamYes');
    expect(answer.advice).toContain('advice.scam');
    expect(answer.facts.some((f) => f.id === 'scam')).toBe(true);
  });

  it('flags failed transaction and high gas fee as warn', () => {
    const tx = createTx({
      tx: {
        name: 'swap',
        status: 0,
        from_addr: '0xuser000000000000000000000000000000000001',
        to_addr: '0xrouter0000000000000000000000000000000001',
        eth_gas_fee: 0.03,
        usd_gas_fee: 72,
        params: [],
        value: 0,
        message: null,
      },
    });
    const ctx = baseContext();
    const checks = evaluateHistoryTxChecks(tx, ctx, t);

    expect(computeHistoryVerdict(checks)).toBe('warn');
    expect(checks.find((c) => c.id === 'status')?.level).toBe('warn');
    expect(checks.find((c) => c.id === 'gas')?.level).toBe('warn');

    const suggestions = getSuggestedHistoryQuestions(tx, checks, []);
    expect(suggestions).toContain('failed');
    expect(suggestions).toContain('gas');

    const failedAnswer = answerHistoryTxQuestion(
      'Why did it fail?',
      undefined,
      tx,
      checks,
      ctx,
      t
    );
    expect(failedAnswer.text).toContain('answer.failedYes');
    expect(failedAnswer.advice).toContain('advice.failed');

    const gasAnswer = answerHistoryTxQuestion(
      '花了多少手续费',
      undefined,
      tx,
      checks,
      ctx,
      t
    );
    expect(gasAnswer.text).toContain('answer.gasFailed');
  });

  it('distinguishes unlimited approve, bounded approve, and revoke', () => {
    const ctx = baseContext();
    const usdcToken = makeToken('0xusdc', 'USDC', 1);
    const unlimitedTx = createTx({
      cate_id: 'approve',
      sends: [],
      receives: [],
      project_item: undefined,
      project_id: null,
      approve_token: usdcToken,
      token_approve: {
        token_id: '0xusdc',
        spender: '0xtrusted0000000000000000000000000000000001',
        value: 1e25,
      },
    });
    const unlimitedChecks = evaluateHistoryTxChecks(unlimitedTx, ctx, t);
    expect(computeHistoryVerdict(unlimitedChecks)).toBe('warn');
    expect(unlimitedChecks.find((c) => c.id === 'approval')?.level).toBe(
      'warn'
    );
    expect(
      unlimitedChecks.find((c) => c.id === 'counterparty')?.result
    ).toContain('label=Main Vault');

    const suggestions = getSuggestedHistoryQuestions(
      unlimitedTx,
      unlimitedChecks,
      ['summary']
    );
    expect(suggestions).not.toContain('summary');
    expect(suggestions).toContain('approval');
    expect(suggestions).toContain('revoke');

    const revokeAnswer = answerHistoryTxQuestion(
      'Should I revoke?',
      undefined,
      unlimitedTx,
      unlimitedChecks,
      ctx,
      t
    );
    expect(revokeAnswer.text).toContain('answer.revokeGuide');
    expect(revokeAnswer.advice).toContain('advice.revoke');

    const revokeTx = createTx({
      cate_id: 'revoke',
      sends: [],
      receives: [],
      approve_token: usdcToken,
      token_approve: {
        token_id: '0xusdc',
        spender: '0xtrusted0000000000000000000000000000000001',
        value: 0,
      },
    });
    const revokeChecks = evaluateHistoryTxChecks(revokeTx, ctx, t);
    expect(computeHistoryVerdict(revokeChecks)).toBe('ok');
    expect(revokeChecks.find((c) => c.id === 'approval')?.result).toContain(
      'approvalRevoke'
    );
  });

  it('returns unknown verdict when counterparty is unlabeled and all other checks pass', () => {
    const tx = createTx({
      cate_id: 'send',
      project_item: undefined,
      project_id: null,
      receives: [],
      other_addr: '0xunknown0000000000000000000000000000000099',
    });
    const ctx = baseContext();
    const checks = evaluateHistoryTxChecks(tx, ctx, t);

    expect(computeHistoryVerdict(checks)).toBe('unknown');
    expect(checks.find((c) => c.id === 'counterparty')?.level).toBe('unknown');

    const counterpartyAnswer = answerHistoryTxQuestion(
      'Who is this address?',
      undefined,
      tx,
      checks,
      ctx,
      t
    );
    expect(counterpartyAnswer.advice).toContain('advice.counterparty');
  });
});
