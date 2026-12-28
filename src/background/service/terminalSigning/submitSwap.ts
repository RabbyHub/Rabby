import { INTERNAL_REQUEST_ORIGIN } from 'consts';
import { buildPendingTxList } from '@/utils/transaction';
import { PRE_EXEC_SCOPE, getNextNonceOfScope } from '@/utils/preExecScope';
import { preExecBatch } from './batchPreExec';
import {
  Batch,
  SigningBusy,
  SigningNotStarted,
  schedulerFor,
} from './scheduler';
import BigNumber from 'bignumber.js';
import { DEX_ENUM, getSpender } from '@rabby-wallet/rabby-swap';
import { getChainById } from '@rabby-wallet/rabby-swap/dist/chain';
import { SWAP_BRIDGE_TAG } from '@/constant/swapBridgeTag';
import { findChain } from '@/utils/chain';
import { isSameAccount } from '@/utils/account';
import {
  keyringService,
  openapiService,
  preferenceService,
  swapService,
  transactionHistoryService,
} from '../index';
import { hasBlockedAddress } from '../blockedAddress';
import type { Account } from '../preference';
import { submitTerminalTx } from './gasPayment';
import { internalSigningBridge } from './internalSigningBridge';
import { evaluateSigningPolicy } from './policy';
import { resolveTerminalTxNetwork } from './popupHandoffBridge';
import { terminalSigningService } from './service';
import { parseTerminalTx } from './txExecutor';
import { swapChains, swapSchema, validateSwap, TerminalSwap } from './swap';

const origin = 'rabby://terminal/trade';
let busy = false;

export function terminalSwapContext(chainId: number) {
  const revision = terminalSigningService.walletRevision;
  const mev =
    [1, 56].includes(chainId) && swapService.getSwapPreferMEVGuarded();
  const chain = findChain({ id: chainId });
  if (
    !chain ||
    chain.isTestnet ||
    !swapChains.includes(chainId) ||
    getChainById(chainId)?.enum !== chain.enum
  )
    return { revision, mev: false, available: false };
  try {
    resolveTerminalTxNetwork(chainId, mev);
    return { revision, mev, available: true };
  } catch {
    return { revision, mev, available: false };
  }
}

export async function submitSwap(
  input: TerminalSwap,
  readAllowance: (
    serverId: string,
    token: string,
    spender: string,
    owner: Account
  ) => Promise<string>
) {
  if (busy)
    return {
      hash: undefined,
      hashes: [] as string[],
      uncertain: false,
      busy: true,
    };
  const request = swapSchema.parse(input);
  const {
    chainId,
    address,
    accountType,
    revision,
    mev,
    expires,
    pay,
    receive,
    dexId,
    txs,
    amount,
    output,
  } = request;
  const chain = findChain({ id: chainId });
  const account = preferenceService.getCurrentAccount();
  if (
    !chain ||
    !account ||
    account.type !== accountType ||
    account.address.toLowerCase() !== address
  )
    throw new Error('Swap account mismatch');
  const checkSession = terminalSigningService.captureWalletSession();
  const check = () => {
    checkSession();
    const current = preferenceService.getCurrentAccount();
    const context = terminalSwapContext(chainId);
    if (
      !context.available ||
      context.mev !== mev ||
      context.revision !== revision ||
      !current ||
      !isSameAccount(account, current) ||
      !keyringService.isUnlocked() ||
      expires <= Date.now() ||
      expires > Date.now() + 20000
    )
      throw new Error('Expired swap');
  };
  check();
  busy = true;
  const hashes: string[] = [];
  let attempting = false;
  const scheduler = schedulerFor(terminalSigningService);
  let batch: Batch | undefined;
  try {
    const spender = getSpender(dexId, chain.enum);
    const native = pay === chain.nativeTokenAddress;
    const wrap = dexId === DEX_ENUM.WRAPTOKEN;
    if (!native && !wrap && (!spender || !/^0x[a-f0-9]{40}$/.test(pay)))
      throw new Error('Invalid swap token');
    const [allowance, fromToken, toToken, blocked] = await Promise.all([
      native || wrap
        ? '0'
        : readAllowance(chain.serverId, pay, spender!, account),
      openapiService.getToken(address, chain.serverId, pay),
      openapiService.getToken(address, chain.serverId, receive),
      hasBlockedAddress([
        address,
        pay,
        receive,
        spender,
        ...txs.map((tx) => tx.to),
      ]),
    ]);
    check();
    validateSwap(request, BigInt(allowance));
    const policy = terminalSigningService.getAllowlist();
    if (
      blocked ||
      [pay, receive, spender].some(
        (id) => id && policy.blockedAddresses.includes(id.toLowerCase())
      ) ||
      fromToken.chain !== chain.serverId ||
      toToken.chain !== chain.serverId ||
      fromToken.id.toLowerCase() !== pay ||
      toToken.id.toLowerCase() !== receive ||
      BigInt(fromToken.raw_amount_hex_str || '0') < BigInt(amount)
    )
      throw new Error('Invalid swap assets');
    const network = resolveTerminalTxNetwork(chainId, mev);
    // Bind the entire sequence to the reviewed route. Recheck it after signing.
    network.beforeSign = check;
    network.beforeBroadcast = check;
    if (mev) {
      network.nativeSubmit = (signed) =>
        submitTerminalTx(openapiService, signed, {
          from: address,
          origin,
          gasType: null,
          pushType: 'mev',
        });
    }
    check();
    batch = scheduler.reserve(txs.length);
    const swapHistory = () => {
      const list = transactionHistoryService.getList?.(address);
      return {
        pendings: (list?.pendings ?? []).filter(
          (group) => group.chainId === chainId
        ),
        completeds: (list?.completeds ?? []).filter(
          (group) => group.chainId === chainId
        ),
      };
    };
    const localSwapNonce = () => {
      const { pendings, completeds } = swapHistory();
      return getNextNonceOfScope(
        [...pendings, ...completeds],
        chainId,
        PRE_EXEC_SCOPE.Swap
      );
    };
    if (txs.length > 1) {
      // Simulate the reviewed sequence, then submit the original validated envelopes.
      // Neither the simulator nor a changed nonce may rewrite the quote.
      await preExecBatch({
        address,
        chainId,
        steps: txs,
        network,
        origin,
        policy,
        checkSession: check,
        localNonce: localSwapNonce,
        pendingTxs: (nonce) =>
          buildPendingTxList(
            swapHistory().pendings,
            nonce,
            PRE_EXEC_SCOPE.Swap
          ),
        simulate: (input) =>
          openapiService.preExecTx({
            ...input,
            origin: INTERNAL_REQUEST_ORIGIN,
          }),
      });
    } else {
      const tx = txs[0];
      const { payload } = parseTerminalTx(tx, chainId);
      const result = evaluateSigningPolicy(
        {
          origin,
          scope: 'internal',
          accountRef: address,
          chainId,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload,
        },
        policy
      );
      if (
        result.decision !== 'eligible' ||
        result.riskLevel !== 'none' ||
        result.allowlistMatch !== 'matched' ||
        (tx.maxFeePerGas && !network.supports1559)
      )
        throw new Error('Swap policy denied');
      const pending = await network.requestETHRpc('eth_getTransactionCount', [
        address,
        'pending',
      ]);
      if (typeof pending !== 'string' || !/^0x[0-9a-f]+$/i.test(pending))
        throw new Error('Stale swap nonce');
      const expected = Math.max(Number(pending), localSwapNonce() ?? 0);
      if (
        !Number.isSafeInteger(expected) ||
        BigInt(expected) !== BigInt(txs[0].nonce)
      )
        throw new Error('Stale swap nonce');
    }
    for (const tx of txs) {
      check();
      attempting = true;
      const hash = await internalSigningBridge.requestInternalSendTransaction({
        moduleOrigin: origin,
        swapNetwork: network,
        batch,
        index: hashes.length,
        account,
        chainId,
        tx,
      });
      if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error('Missing swap hash');
      hashes.push(hash);
      attempting = false;
    }
    const hash = hashes[hashes.length - 1];
    const fromAmount = new BigNumber(amount)
      .shiftedBy(-fromToken.decimals)
      .toNumber();
    const toAmount = new BigNumber(output)
      .shiftedBy(-toToken.decimals)
      .toNumber();
    const slippage = Number(request.slippage) / 100;
    // The hash already exists. Neither observer may trigger another submission.
    try {
      transactionHistoryService.addSwapTxHistory({
        address,
        chainId,
        fromToken,
        toToken,
        fromAmount,
        toAmount,
        slippage,
        dexId,
        status: 'pending',
        hash,
        createdAt: Date.now(),
      });
    } catch {
      /* Ordinary transaction history is recorded by the bridge. */
    }
    try {
      void swapService.postSwap(chain.enum, hash, txs[txs.length - 1], {
        quote: {
          pay_token_id: pay,
          receive_token_id: receive,
          pay_token_amount: fromAmount,
          receive_token_amount: toAmount,
          slippage,
        },
        dex_id: dexId,
        fee_rate: Number(request.feeRate),
        tag: SWAP_BRIDGE_TAG.Swap,
      });
    } catch {
      /* Do not reinterpret an observer error as a failed broadcast. */
    }
    return { hash, hashes, uncertain: false };
  } catch (error) {
    if (error instanceof SigningBusy)
      return {
        hash: undefined,
        hashes,
        uncertain: false,
        busy: !hashes.length,
      };
    return {
      hash: undefined,
      hashes,
      uncertain: attempting && !(error instanceof SigningNotStarted),
    };
  } finally {
    if (batch) scheduler.release(batch);
    busy = false;
  }
}
