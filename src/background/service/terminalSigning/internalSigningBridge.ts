import {
  allowConcurrentReviews,
  schedulerFor,
  Batch,
  SigningBusy,
  SigningNotStarted,
} from './scheduler';
import { INTERNAL_REQUEST_ORIGIN, KEYRING_CLASS } from 'consts';
import { PRE_EXEC_SCOPE } from '@/utils/preExecScope';
import type { PreExecScope } from '@/utils/preExecScope';
import { parseTypedDataJson } from '@/background/utils/typedDataTypes';
import { findChain } from '@/utils/chain';
import {
  keyringService,
  signTextHistoryService,
  transactionHistoryService,
  transactionWatchService,
} from '../index';
import type { Account } from '../preference';
import { saveTerminalDisplayPayload } from './displayPayloadStore';
import { SUPPORTED_HARDWARE_KEYRINGS } from './hardwareExecutor';
import { createHardwareKeyringExecutor } from './hardwareKeyring';
import type { InternalSigningModuleOrigin } from './moduleRegistry';
import { evaluateSigningPolicy } from './policy';
import { resolveTerminalTxNetwork } from './popupHandoffBridge';
import { terminalSigningService } from './service';
import type { TerminalSigningService } from './service';
import {
  bindInternalTerminalPayload,
  settleInternalTerminalPayload,
} from './signedReceiptVault';
import { parseTerminalTx } from './txExecutor';
import type { TxNetwork } from './txExecutor';
import type { TerminalSigningInput, TerminalSigningRequestView } from './types';

export type InternalTerminalModuleOrigin = InternalSigningModuleOrigin;

export interface InternalPersonalSignRequest {
  readonly moduleOrigin: InternalTerminalModuleOrigin;
  readonly account: Account;
  readonly chainId?: number;
  readonly message: string;
  /** Default true for trusted internal modules (mirrors popup direct-sign UX). */
  readonly silent?: boolean;
}

export interface InternalTypedDataV4Request {
  readonly moduleOrigin: InternalTerminalModuleOrigin;
  readonly account: Account;
  readonly chainId: number;
  readonly typedDataJson: string;
  /** Default true for low/medium-risk internal actions; high-risk / approveAgent always requires review. */
  readonly silent?: boolean;
}

export interface InternalSendTransactionRequest {
  readonly moduleOrigin: InternalTerminalModuleOrigin;
  readonly account: Account;
  readonly chainId: number;
  readonly tx: unknown;
  readonly batch?: Batch;
  readonly index?: number;
  /** Background-only network pinned by submitSwap for the validated batch. */
  readonly swapNetwork?: TxNetwork;
  perpsNetwork?: TxNetwork;
  /** Optional background guard for time-limited funding quotes. */
  readonly checkFunding?: () => void;
  /** Default true for trusted internal modules (mirrors popup direct-sign UX). */
  readonly silent?: boolean;
}

interface InternalBridgeDependencies {
  service: Pick<
    TerminalSigningService,
    | 'submitBoundInternal'
    | 'decideApproval'
    | 'getAllowlist'
    | 'getRequest'
    | 'cancelRequest'
    | 'subscribe'
    | 'listRequests'
  >;
  isUnlocked(): boolean;
  hasAccount(account: Account): Promise<boolean>;
  isHardwareExecutionEnabled?(): boolean;
  resolveNetwork?(chainId: number): TxNetwork;
  recordTextHistory?(entry: {
    address: string;
    origin: string;
    text: string;
    type: 'personalSign' | 'ethSignTypedDataV4';
  }): void;
  recordTxHistory?(entry: {
    rawTx: unknown;
    hash: string;
    origin: string;
    pushType?: 'mev';
  }): void;
}

function isSoftwareAccountType(type: string) {
  return type === KEYRING_CLASS.PRIVATE_KEY || type === KEYRING_CLASS.MNEMONIC;
}

function isHardwareAccountType(type: string) {
  return SUPPORTED_HARDWARE_KEYRINGS.some((kind) => kind === type);
}

export function createInternalSigningBridge(deps: InternalBridgeDependencies) {
  const { service } = deps;

  function canUseInternalTerminalSigning(account?: Pick<Account, 'type'>) {
    if (!account?.type) return false;
    if (isSoftwareAccountType(account.type)) return true;
    return (
      deps.isHardwareExecutionEnabled?.() === true &&
      isHardwareAccountType(account.type)
    );
  }

  async function runInternalRequest(params: {
    moduleOrigin: InternalTerminalModuleOrigin;
    account: Account;
    chainId: number;
    input: TerminalSigningInput;
    silent: boolean;
    tx?: ReturnType<typeof parseTerminalTx>;
    batch?: Batch;
    index?: number;
    swapNetwork?: TxNetwork;
    perpsNetwork?: TxNetwork;
    checkFunding?: () => void;
    typedDataJson?: string;
    rawMessage?: string;
  }): Promise<string> {
    const {
      moduleOrigin,
      account,
      chainId,
      input,
      silent,
      tx,
      swapNetwork,
      typedDataJson,
    } = params;
    if (!deps.isUnlocked()) throw new Error('Wallet locked');
    if (!canUseInternalTerminalSigning(account)) {
      throw new Error('Account type is not supported for terminal signing');
    }
    const checkSession =
      service === terminalSigningService
        ? terminalSigningService.captureWalletSession()
        : undefined;
    if (!(await deps.hasAccount(account))) {
      throw new Error('Account not found in keyring');
    }
    checkSession?.();
    if (!deps.isUnlocked()) throw new Error('Wallet locked');
    const accountRef = account.address.toLowerCase();
    const preview = evaluateSigningPolicy(input, service.getAllowlist());
    const preferInline =
      silent &&
      input.signerKind === 'software' &&
      preview.decision === 'eligible' &&
      preview.riskLevel === 'none' &&
      preview.allowlistMatch === 'matched';

    if (params.batch && !preferInline)
      throw new Error('Batch requires inline eligibility');
    if (
      service
        .listRequests()
        .some(
          (r) =>
            (!allowConcurrentReviews() && r.settledAt === undefined) ||
            r.status === 'transferring' ||
            r.activeApproval?.approvalComponent === 'DappPopup'
        ) ||
      (preferInline && !params.batch && schedulerFor(service).busy)
    )
      throw new SigningBusy();
    const source: TerminalSigningRequestView = service.submitBoundInternal(
      {
        ...input,
        approvalComponent: preferInline ? 'Inline' : 'TerminalReview',
      },
      params.batch,
      params.index
    );
    const { requestId, revision } = source;
    if (!source.activeApproval) {
      if (source.status === 'queued') service.cancelRequest(requestId);
      const baseReason =
        source.outcomeReason ?? source.status ?? 'Signing request denied';
      const detail =
        source.status === 'blocked' && source.policyReasons.length
          ? `${baseReason} (${source.policyReasons.join(', ')})`
          : baseReason;
      throw new Error(detail);
    }

    const canSilentExecute =
      silent &&
      source.scope === 'internal' &&
      source.signerKind === 'software' &&
      source.activeApproval.approvalComponent === 'Inline' &&
      source.policyDecision === 'eligible' &&
      source.riskLevel === 'none' &&
      source.allowlistMatch === 'matched';

    if (
      source.activeApproval.approvalComponent === 'Inline' &&
      !canSilentExecute
    ) {
      // Never auto-confirm requests that did not pass registered module constraints.
      service.cancelRequest(requestId);
      throw new Error(
        'Internal signing request did not pass module constraints'
      );
    }

    const live = service === terminalSigningService;
    if (live) {
      try {
        if (
          input.signingKind === 'eth_signTypedData_v4' &&
          typeof typedDataJson === 'string'
        ) {
          saveTerminalDisplayPayload(requestId, {
            kind: 'eth_signTypedData_v4',
            typedDataJson,
          });
        } else if (input.signingKind === 'personal_sign') {
          saveTerminalDisplayPayload(requestId, {
            kind: 'personal_sign',
            message: input.payload.message,
          });
        } else if (tx) {
          saveTerminalDisplayPayload(requestId, {
            kind: 'eth_sendTransaction',
            tx: {
              from: tx.from,
              to: tx.payload.to,
              value: tx.payload.value,
              data: tx.payload.data,
              nonce: tx.payload.nonce?.toString(),
              gas: tx.gas,
              gasPrice: tx.gasPrice,
              maxFeePerGas: tx.payload.maxFeePerGas,
              maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
            },
          });
        }

        const binding = {
          requestId,
          revision,
          accountRef,
          keyringType: account.type,
        };
        if (input.signingKind === 'eth_sendTransaction' && tx) {
          bindInternalTerminalPayload(
            source,
            {
              ...binding,
              signingKind: 'eth_sendTransaction',
              ...tx,
              resolveNetwork: swapNetwork
                ? () => swapNetwork
                : (id) => {
                    const network =
                      params.perpsNetwork ??
                      (deps.resolveNetwork ?? resolveTerminalTxNetwork)(id);
                    if (!params.batch) return network;
                    return {
                      ...network,
                      beforeSign: () => {
                        checkSession?.();
                        params.checkFunding?.();
                        network.beforeSign?.();
                      },
                      beforeBroadcast: () => {
                        checkSession?.();
                        params.checkFunding?.();
                        network.beforeBroadcast?.();
                      },
                    };
                  },
            },
            keyringService,
            createHardwareKeyringExecutor
          );
        } else if (input.signingKind === 'personal_sign') {
          bindInternalTerminalPayload(
            source,
            {
              ...binding,
              signingKind: 'personal_sign',
              payload: input.payload,
            },
            keyringService,
            createHardwareKeyringExecutor
          );
        } else if (
          input.signingKind === 'eth_signTypedData_v4' &&
          typeof typedDataJson === 'string'
        ) {
          bindInternalTerminalPayload(
            source,
            {
              ...binding,
              signingKind: 'eth_signTypedData_v4',
              payload: input.payload,
              typedDataJson,
            },
            keyringService,
            createHardwareKeyringExecutor
          );
        }
      } catch (err) {
        service.cancelRequest(requestId);
        throw err;
      }
    }

    return await new Promise<string>((resolve, reject) => {
      let done = false;
      const check = () => {
        if (done) return;
        const current = service.getRequest(requestId);
        if (
          current &&
          current.revision === revision &&
          current.settledAt === undefined
        ) {
          return;
        }
        done = true;
        unsubscribe();
        const signed =
          !!current &&
          current.revision === revision &&
          current.status === 'signed';
        if (current && current.settledAt === undefined) {
          service.cancelRequest(requestId);
        }

        if (!signed) {
          if (live) settleInternalTerminalPayload(requestId, false);
          reject(
            current?.status === 'rejected' &&
              tx &&
              input.signerKind === 'software'
              ? new SigningNotStarted('Transaction rejected before signing')
              : new Error(
                  current?.outcomeReason ?? current?.status ?? 'cancelled'
                )
          );
          return;
        }

        if (!live) {
          resolve(requestId);
          return;
        }

        const settled = settleInternalTerminalPayload(requestId, true);
        if (!settled?.result) {
          reject(new Error('Missing verified internal signature'));
          return;
        }

        try {
          if (
            input.signingKind === 'eth_sendTransaction' &&
            settled.submittedRawTx
          ) {
            deps.recordTxHistory?.({
              rawTx: settled.submittedRawTx,
              hash: settled.result,
              origin: moduleOrigin,
              ...(swapNetwork?.nativeSubmit && { pushType: 'mev' }),
            });
          } else if (input.signingKind === 'personal_sign') {
            deps.recordTextHistory?.({
              address: accountRef,
              origin: moduleOrigin,
              text: input.payload.message,
              type: 'personalSign',
            });
          } else if (
            input.signingKind === 'eth_signTypedData_v4' &&
            typeof typedDataJson === 'string'
          ) {
            deps.recordTextHistory?.({
              address: accountRef,
              origin: moduleOrigin,
              text: typedDataJson,
              type: 'ethSignTypedDataV4',
            });
          }
        } catch {
          // History recording must not roll back a completed signature/broadcast.
        }

        resolve(settled.result);
      };
      const unsubscribe = service.subscribe(check);
      if (canSilentExecute && source.activeApproval) {
        void service.decideApproval(source.activeApproval, 'confirm').then(
          (accepted) => {
            if (!accepted) {
              if (!done) service.cancelRequest(requestId);
              check();
            }
          },
          () => {
            if (!done) service.cancelRequest(requestId);
            check();
          }
        );
      }
      check();
    });
  }

  async function requestInternalPersonalSign({
    moduleOrigin,
    account,
    chainId = 1,
    message,
    silent = true,
  }: InternalPersonalSignRequest): Promise<string> {
    if (typeof message !== 'string' || !message.length) {
      throw new Error('Invalid signing message');
    }
    const accountRef = account.address.toLowerCase();
    const signerKind = isHardwareAccountType(account.type)
      ? 'hardware'
      : 'software';
    const allowInline = silent && signerKind === 'software';
    return runInternalRequest({
      moduleOrigin,
      account,
      chainId,
      silent: allowInline,
      rawMessage: message,
      input: {
        origin: moduleOrigin,
        scope: 'internal',
        accountRef,
        chainId,
        signerKind,
        approvalComponent: allowInline ? 'Inline' : 'TerminalReview',
        signingKind: 'personal_sign',
        payload: { chainId, message },
      },
    });
  }

  async function requestInternalTypedDataV4({
    moduleOrigin,
    account,
    chainId,
    typedDataJson,
    silent = true,
  }: InternalTypedDataV4Request): Promise<string> {
    const { json, hasProtoKey } = parseTypedDataJson(typedDataJson);
    const { primaryType, domain, message } = json;
    if (
      hasProtoKey ||
      !message ||
      (domain.chainId != null && Number(domain.chainId) !== chainId)
    ) {
      throw new Error('Invalid typed data payload');
    }
    const accountRef = account.address.toLowerCase();
    const signerKind = isHardwareAccountType(account.type)
      ? 'hardware'
      : 'software';
    const actions = [primaryType, message.action, message.type, message.op];
    const isAgentGrant = actions.some((a) => /approve_?agent$/i.test(a));
    // Agent authorizations always require explicit TerminalReview.
    const allowInline = silent && signerKind === 'software' && !isAgentGrant;
    return runInternalRequest({
      moduleOrigin,
      account,
      chainId,
      silent: allowInline,
      typedDataJson,
      input: {
        origin: moduleOrigin,
        scope: 'internal',
        accountRef,
        chainId,
        signerKind,
        approvalComponent: allowInline ? 'Inline' : 'TerminalReview',
        signingKind: 'eth_signTypedData_v4',
        action: isAgentGrant ? 'approveAgent' : undefined,
        payload: {
          chainId,
          primaryType,
          domainName: domain.name,
          verifyingContract: domain.verifyingContract,
          messageSummary: JSON.stringify(message),
        },
      },
    });
  }

  async function requestInternalSendTransaction({
    moduleOrigin,
    account,
    chainId,
    tx: rawTx,
    batch,
    index,
    swapNetwork,
    perpsNetwork,
    checkFunding,
    silent = true,
  }: InternalSendTransactionRequest): Promise<string> {
    if (perpsNetwork && (!batch || moduleOrigin !== 'rabby://terminal/perps'))
      throw new Error('Invalid Perps network binding');
    if ((moduleOrigin === 'rabby://terminal/trade') !== !!swapNetwork)
      throw new Error('Invalid swap network binding');
    const accountRef = account.address.toLowerCase();
    const parsed = parseTerminalTx(rawTx, chainId);
    if (parsed.from !== accountRef) {
      throw new Error('Transaction sender does not match signing account');
    }
    const signerKind = isHardwareAccountType(account.type)
      ? 'hardware'
      : 'software';
    const allowInline = silent && signerKind === 'software';
    return runInternalRequest({
      moduleOrigin,
      account,
      chainId,
      silent: allowInline,
      tx: parsed,
      batch,
      index,
      swapNetwork,
      perpsNetwork,
      checkFunding,
      input: {
        origin: moduleOrigin,
        scope: 'internal',
        accountRef,
        chainId,
        signerKind,
        approvalComponent: allowInline ? 'Inline' : 'TerminalReview',
        signingKind: 'eth_sendTransaction',
        payload: parsed.payload,
      },
    });
  }

  return {
    canUseInternalTerminalSigning,
    requestInternalPersonalSign,
    requestInternalTypedDataV4,
    requestInternalSendTransaction,
  };
}

const INTERNAL_MODULE_PRE_EXEC_SCOPE: Partial<
  Record<InternalTerminalModuleOrigin, PreExecScope>
> = {
  'rabby://terminal/trade': PRE_EXEC_SCOPE.Swap,
  'rabby://terminal/perps': PRE_EXEC_SCOPE.Perps,
  'rabby://terminal/gas-account': PRE_EXEC_SCOPE.GasAccount,
};

export const internalSigningBridge = createInternalSigningBridge({
  service: terminalSigningService,
  isUnlocked: () => keyringService.isUnlocked(),
  async hasAccount(account) {
    try {
      const keyring = await keyringService.getKeyringForAccount(
        account.address,
        account.type
      );
      return Boolean(keyring);
    } catch {
      return false;
    }
  },
  isHardwareExecutionEnabled: () => false,
  resolveNetwork: resolveTerminalTxNetwork,
  recordTextHistory(entry) {
    if (typeof signTextHistoryService?.createHistory === 'function') {
      signTextHistoryService.createHistory({
        ...entry,
        origin: INTERNAL_REQUEST_ORIGIN,
      });
    }
  },
  recordTxHistory({ rawTx, hash, pushType, origin }) {
    if (typeof transactionHistoryService?.addTx === 'function') {
      // Keep the wallet site origin. Only the trusted module determines which
      // pending transactions a later batch may replay.
      const preExecScope =
        INTERNAL_MODULE_PRE_EXEC_SCOPE[origin as InternalTerminalModuleOrigin];
      transactionHistoryService.addTx({
        ...(preExecScope && { $ctx: { ga: { preExecScope } } }),
        tx: {
          rawTx: rawTx as any,
          createdAt: Date.now(),
          isCompleted: false,
          hash,
          failed: false,
          ...(pushType && { pushType }),
        },
        explain: undefined as any,
        actionData: undefined as any,
        origin: INTERNAL_REQUEST_ORIGIN,
        isDropFailed: true,
        isReplacement: true,
      });
    }
    const submitted = rawTx as
      | { from?: string; nonce?: string; chainId?: number }
      | undefined;
    const chain =
      submitted?.chainId !== undefined
        ? findChain({ id: submitted.chainId })
        : undefined;
    if (
      submitted?.from &&
      submitted?.nonce !== undefined &&
      chain?.enum &&
      typeof transactionWatchService?.addTx === 'function'
    ) {
      transactionWatchService.addTx(
        `${submitted.from}_${submitted.nonce}_${chain.enum}`,
        {
          nonce: submitted.nonce,
          hash,
          chain: chain.enum,
        }
      );
    }
  },
});
