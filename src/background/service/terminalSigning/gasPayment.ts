import { bytesToHex } from '@ethereumjs/util';
import type { TypedTransaction } from '@ethereumjs/tx';
import type { Tx, TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { nanoid } from 'nanoid';
import type openapi from '../openapi';
import { submitSignedTx } from '../../utils/submitSignedTx';
import type { TerminalGasQuote, TerminalDecideOptions } from './types';

type Api = Pick<
  typeof openapi,
  'checkGasAccountTxs' | 'gasLessTxCheck' | 'preExecTx' | 'submitTxV2'
>;
export function unavailableGasQuote(
  reason: NonNullable<TerminalGasQuote['reason']>
): TerminalGasQuote {
  return { id: '', status: 'unavailable', free: false, reason };
}
type Session = { accountId?: string; sig?: string };
export type BackendSubmit = (
  signed: TypedTransaction
) => Promise<string | undefined>;
const hex = (value: bigint) => '0x' + value.toString(16);

export function toTerminalTx(tx: TypedTransaction, from: string) {
  if (!tx.to) throw new Error('Missing recipient');
  return {
    chainId: Number(tx.common.chainId()),
    from,
    to: tx.to.toString(),
    value: hex(tx.value),
    data: bytesToHex(tx.data),
    nonce: hex(tx.nonce),
    gas: hex(tx.gasLimit),
    ...('gasPrice' in tx
      ? { gasPrice: hex(tx.gasPrice) }
      : {
          maxFeePerGas: hex(tx.maxFeePerGas),
          maxPriorityFeePerGas: hex(tx.maxPriorityFeePerGas),
        }),
  };
}

// Only called after the executor has verified the sender and exact signed bytes.
export async function submitTerminalTx(
  api: Pick<Api, 'submitTxV2'>,
  signed: TypedTransaction,
  {
    from,
    origin,
    gasType,
    pushType,
    logId = '',
    sig,
  }: {
    from: string;
    origin: string;
    gasType: 'gas_account' | 'gasless' | null;
    pushType: 'default' | 'mev';
    logId?: string;
    sig?: string;
  }
) {
  const result = await submitSignedTx(api, {
    context: {
      origin,
      log_id: logId,
      tx: {
        ...toTerminalTx(signed, from),
        r: hex(signed.r!),
        s: hex(signed.s!),
        v: hex(signed.v!),
      },
    },
    gasType,
    ...(sig ? { sig } : {}),
    pushType,
  });
  return result.err ? undefined : result.tx_id;
}

// Quotes belong to one external handoff. Login credentials stay in the background.
export function createGasPayment(
  api: Api,
  session: () => Session,
  supported: () => boolean,
  origin: string,
  from: string
) {
  const quotes = new Map<
    string,
    {
      digest: string;
      quote: TerminalGasQuote;
      auth: Session;
      approvalId: string;
    }
  >();
  const same = (auth: Session) => {
    const current = session();
    return auth.sig === current.sig && auth.accountId === current.accountId;
  };
  async function check(tx: Tx, auth: Session) {
    const wire = { ...tx, gasPrice: tx.gasPrice ?? tx.maxFeePerGas };
    const account = api
      .checkGasAccountTxs({
        sig: auth.sig || '',
        account_id: auth.accountId || from,
        tx_list: [wire],
      })
      .catch(() => undefined);
    const pre = await api
      .preExecTx({
        tx: wire,
        origin,
        address: from,
        updateNonce: false,
        pending_tx_list: [],
      })
      .catch(() => undefined);
    const usd = (tokens: TokenItem[] = []) =>
      tokens.reduce(
        (sum, t) =>
          sum + (Number(t.raw_amount || 0) / 10 ** t.decimals) * (t.price || 0),
        0
      );
    const gasUsed = pre?.gas?.gas_used;
    const free =
      pre?.pre_exec?.success && gasUsed && gasUsed > 0
        ? await api
            .gasLessTxCheck({
              tx: wire,
              gasUsed,
              preExecSuccess: true,
              usdValue: Math.max(
                usd(pre.balance_change?.send_token_list),
                usd(pre.balance_change?.receive_token_list)
              ),
            })
            .catch(() => undefined)
        : undefined;
    const result = await account;
    const cost = result?.gas_account_cost;
    const status: TerminalGasQuote['status'] = !result
      ? 'unavailable'
      : result.chain_not_support
      ? 'unsupported'
      : !auth.sig || !auth.accountId
      ? 'login'
      : result.balance_is_enough === false
      ? 'insufficient'
      : result.chain_not_support === false &&
        result.is_gas_account === true &&
        result.balance_is_enough === true &&
        (!result.err_msg ||
          result.err_msg.toLowerCase() ===
            'gas balance is not enough for transaction') &&
        cost &&
        [cost.estimate_tx_cost, cost.gas_cost, cost.total_cost].every(
          (n) => Number.isFinite(n) && n >= 0
        )
      ? 'ready'
      : 'unavailable';
    const reason: TerminalGasQuote['reason'] =
      status !== 'unavailable'
        ? undefined
        : !result
        ? 'service'
        : result.err_msg || result.is_gas_account === false
        ? 'ineligible'
        : 'invalidQuote';
    return {
      reason,
      status,
      accountId: auth.accountId,
      estimate: cost?.estimate_tx_cost,
      overhead: cost?.gas_cost,
      max: cost?.total_cost,
      free: free?.is_gasless === true,
      promotion: free?.promotion?.config?.button_text,
      gasUsed,
      logId: pre?.trace_id || '',
    };
  }
  return {
    async submitNative(signed: TypedTransaction) {
      if (!supported()) throw new Error('Network changed');
      return submitTerminalTx(api, signed, {
        from,
        origin,
        gasType: null,
        pushType: 'default',
      });
    },
    async quote(
      tx: TypedTransaction,
      approvalId: string
    ): Promise<TerminalGasQuote> {
      if (!supported()) return { id: '', status: 'unsupported', free: false };
      const auth = session();
      const { logId: _log, ...info } = await check(
        toTerminalTx(tx, from),
        auth
      );
      if (!same(auth) || !supported()) return unavailableGasQuote('session');
      const quote = { ...info, id: nanoid() };
      if (quotes.size >= 16) quotes.delete(quotes.keys().next().value!);
      quotes.set(quote.id, {
        digest: bytesToHex(tx.getHashedMessageToSign()),
        quote: { ...quote },
        auth,
        approvalId,
      });
      return quote;
    },
    async prepare(
      tx: TypedTransaction,
      payment: Extract<TerminalDecideOptions['payment'], { quoteId: string }>,
      approvalId: string
    ): Promise<BackendSubmit> {
      const saved = quotes.get(payment.quoteId);
      quotes.delete(payment.quoteId);
      if (
        !saved ||
        saved.approvalId !== approvalId ||
        !supported() ||
        !same(saved.auth) ||
        saved.digest !== bytesToHex(tx.getHashedMessageToSign())
      )
        throw new Error('Invalid gas quote');
      const { auth, quote } = saved;
      const next = await check(toTerminalTx(tx, from), auth);
      const account = payment.method === 'gasAccount';
      if (
        !supported() ||
        !same(auth) ||
        (account
          ? quote.status !== 'ready' ||
            next.status !== 'ready' ||
            next.max! > quote.max! ||
            next.estimate! + next.overhead! > quote.estimate! + quote.overhead!
          : payment.method !== 'gasless' || !quote.free || !next.free)
      )
        throw new Error('Payment unavailable');
      return async (signed) => {
        if (
          !supported() ||
          !same(auth) ||
          bytesToHex(signed.getHashedMessageToSign()) !== saved.digest
        )
          throw new Error('Gas session changed');
        return submitTerminalTx(api, signed, {
          from,
          origin,
          gasType: account ? 'gas_account' : 'gasless',
          pushType: 'default',
          logId: next.logId,
          sig: account ? auth.sig : undefined,
        });
      };
    },
  };
}
