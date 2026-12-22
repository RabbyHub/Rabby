import { createGasPayment } from './gasPayment';
import { KEYRING_CLASS } from 'consts';
import eventBus from '@/eventBus';
import { findChain } from '@/utils/chain';
import { parseTypedDataJson } from '@/background/utils/typedDataTypes';
import {
  RPCService,
  openapiService,
  gasAccountService,
  keyringService,
  notificationService,
  permissionService,
  preferenceService,
  signTextHistoryService,
  transactionHistoryService,
  transactionWatchService,
} from '../index';
import { getTxAddressesToCheck, hasBlockedAddress } from '../blockedAddress';
import { SUPPORTED_HARDWARE_KEYRINGS } from './hardwareExecutor';
import { createHardwareKeyringExecutor } from './hardwareKeyring';
import { parseTerminalTx } from './txExecutor';
import type { TxNetwork } from './txExecutor';
import type { Approval, ApprovalKind, ApprovalRef } from '../notification';
import type { Account } from '../preference';
import { terminalSigningService } from './service';
import type { TerminalSigningService } from './service';
import { saveTerminalDisplayPayload } from './displayPayloadStore';
import {
  bindTerminalPayload,
  settleTerminalPayload,
  takeSubmittedTxRecord,
} from './signedReceiptVault';
import type { TerminalSigningInput, TerminalSigningRequestView } from './types';

interface Dependencies {
  service: Pick<
    TerminalSigningService,
    | 'submitRequest'
    | 'beginHandoff'
    | 'getRequest'
    | 'cancelRequest'
    | 'subscribe'
    | 'listRequests'
  >;
  notificationService: Pick<
    typeof notificationService,
    | 'getApproval'
    | 'resolveApprovalFor'
    | 'rejectApprovalFor'
    | 'approvals'
    | 'currentApproval'
    | 'notifiWindowId'
    | 'unLock'
    | 'openNotification'
  >;
  getCurrentAccount(origin: string): Account | null | undefined;
  getSiteChainId(origin: string): number | undefined;
  selectSite?(origin: string): void;
  /** Gate live hardware execution until dedicated USB/QR waiting UI is built. */
  isHardwareExecutionEnabled?(): boolean;
}

interface PopupRef {
  approvalId: string;
  approvalComponent: ApprovalKind;
}

export function resolveTerminalTxNetwork(chainId: number): TxNetwork {
  const chain = findChain({ id: chainId });
  if (!chain || chain.id !== chainId) throw new Error('Unknown chain');
  // Pin one endpoint for the entire execution. The default RPC fallback
  // loop would resubmit after an ambiguous broadcast error.
  const url = RPCService.hasCustomRPC(chain.enum)
    ? RPCService.getRPCByChain(chain.enum)?.url
    : chain.isTestnet && 'rpcUrl' in chain
    ? chain.rpcUrl
    : RPCService.getDefaultRPC(chain.serverId)?.rpcUrl[0];
  if (!url) throw new Error('Missing RPC endpoint');
  return {
    supports1559: !!chain.eip['1559'],
    requestETHRpc: (method, params) =>
      RPCService.defaultRPCRequest(url, method, params),
    isBlocked: (tx) => hasBlockedAddress(getTxAddressesToCheck(tx)),
  };
}

// A sponsored DApp transaction only needs reads here. Some mainnets (including
// Ethereum) have no direct RPC entry. Never send signed bytes through a retrying
// read path, or switch a sponsored submission to a native transfer.
function resolveDappNetwork(
  chainId: number,
  payment: ReturnType<typeof createGasPayment>
): TxNetwork {
  const chain = findChain({ id: chainId });
  if (!chain || chain.id !== chainId) throw new Error('Unknown chain');
  if (chain.isTestnet || RPCService.hasCustomRPC(chain.enum)) {
    return { ...resolveTerminalTxNetwork(chainId), payment };
  }
  const url = RPCService.getDefaultRPC(chain.serverId)?.rpcUrl[0];
  return {
    payment,
    supports1559: !!chain.eip['1559'],
    nativeSubmit: url ? undefined : payment.submitNative,
    requestETHRpc: (method, params) => {
      if (method === 'eth_sendRawTransaction') {
        if (!url) throw new Error('Missing RPC endpoint');
        return RPCService.defaultRPCRequest(url, method, params);
      }
      if (
        ![
          'eth_getTransactionCount',
          'eth_estimateGas',
          'eth_gasPrice',
          'eth_maxPriorityFeePerGas',
          'eth_getBlockByNumber',
        ].includes(method)
      )
        throw new Error('Unsupported transaction read');
      return RPCService.requestDefaultRPC({
        chainServerId: chain.serverId,
        method,
        params,
      });
    },
    isBlocked: (tx) => hasBlockedAddress(getTxAddressesToCheck(tx)),
  };
}

function signingInput(
  { data }: Approval,
  deps: Dependencies
):
  | (TerminalSigningInput & { tx?: ReturnType<typeof parseTerminalTx> })
  | undefined {
  const { origin, account, params, approvalComponent } = data;
  if (
    !origin ||
    !account ||
    params?.session?.origin !== origin ||
    params.session.isFromRabby ||
    !Array.isArray(params.data)
  )
    return;
  const current = deps.getCurrentAccount(origin);
  const chainId = deps.getSiteChainId(origin);
  const accountRef = account.address.toLowerCase();
  if (
    !current ||
    !chainId ||
    current.address.toLowerCase() !== accountRef ||
    current.type !== account.type ||
    current.brandName !== account.brandName
  )
    return;

  const hardware = SUPPORTED_HARDWARE_KEYRINGS.some(
    (type) => type === account.type
  );
  if (
    !hardware &&
    account.type !== KEYRING_CLASS.MNEMONIC &&
    account.type !== KEYRING_CLASS.PRIVATE_KEY
  )
    return;
  const context = {
    origin,
    chainId,
    accountRef,
    scope: 'external',
    signerKind: hardware ? 'hardware' : 'software',
    approvalComponent: 'DappPopup',
  } as const;
  const [first, second] = params.data;
  switch (approvalComponent) {
    case 'SignText':
      if (
        params.method !== 'personal_sign' ||
        second?.toLowerCase() !== accountRef
      )
        return;
      return {
        ...context,
        signingKind: 'personal_sign',
        payload: { chainId, message: first },
      };
    case 'SignTx': {
      if (params.method !== 'eth_sendTransaction' || params.data.length !== 1)
        return;
      const tx = parseTerminalTx(first, chainId);
      if (tx.from !== accountRef) return;
      return {
        ...context,
        signingKind: 'eth_sendTransaction',
        payload: tx.payload,
        tx,
      };
    }
    case 'SignTypedData': {
      if (
        params.method !== 'eth_signTypedData_v4' ||
        typeof second !== 'string' ||
        first?.toLowerCase() !== accountRef
      )
        return;
      const { json, hasProtoKey } = parseTypedDataJson(second);
      const { primaryType, domain, message } = json;
      if (
        hasProtoKey ||
        !message ||
        (domain.chainId != null && Number(domain.chainId) !== chainId)
      )
        return;
      const actions = [primaryType, message.action, message.type, message.op];
      return {
        ...context,
        signingKind: 'eth_signTypedData_v4',
        action: actions.some((a) => /approve_?agent$/i.test(a))
          ? 'approveAgent'
          : undefined,
        payload: {
          chainId,
          primaryType,
          domainName: domain.name,
          verifyingContract: domain.verifyingContract,
          messageSummary: JSON.stringify(message),
        },
      };
    }
  }
}

export function createPopupHandoffBridge(deps: Dependencies) {
  const { service, notificationService: notifications } = deps;

  function handoffCurrentApproval(ref: PopupRef) {
    const current = notifications.getApproval();
    if (
      !ref?.approvalId ||
      !current ||
      current.id !== ref.approvalId ||
      current.data.approvalComponent !== ref.approvalComponent ||
      !['SignText', 'SignTypedData', 'SignTx'].includes(
        ref.approvalComponent
      ) ||
      notifications.notifiWindowId == null ||
      notifications.approvals[0] !== current ||
      service
        .listRequests()
        .some(
          (request) =>
            request.settledAt === undefined &&
            (request.status === 'signing' ||
              request.status === 'transferring' ||
              request.activeApproval?.approvalComponent === 'DappPopup')
        )
    )
      return;

    const approval: ApprovalRef = {
      id: ref.approvalId,
      component: ref.approvalComponent,
    };
    let source: TerminalSigningRequestView;
    let input: TerminalSigningInput;
    let tx: ReturnType<typeof parseTerminalTx> | undefined;
    const keyringType = current.data.account?.type;
    const typedDataJson = current.data.params?.data?.[1];
    try {
      const parsed = signingInput(current, deps);
      if (!parsed) return;
      ({ tx, ...input } = parsed);
      deps.selectSite?.(input.origin);
      source = service.submitRequest(input);
    } catch {
      // Invalid or unsupported wire data never becomes a terminal decision.
      return;
    }
    const { requestId, activeApproval, revision } = source;
    if (notifications.getApproval() !== current) {
      service.cancelRequest(requestId);
      return;
    }
    if (!activeApproval) {
      service.cancelRequest(requestId);
      void notifications.rejectApprovalFor({ approval, error: source.status });
      return;
    }

    // Revoke the actual legacy ref too. Closing a tracked notification window
    // would reject every queued approval, including unrelated requests.
    notifications.notifiWindowId = null;
    notifications.unLock();
    notifications.approvals = notifications.approvals.slice(1);
    notifications.currentApproval = notifications.approvals[0] ?? null;
    if (notifications.currentApproval)
      notifications.openNotification(notifications.currentApproval.winProps);

    const token = service.beginHandoff(requestId, activeApproval);
    const live = service === terminalSigningService;
    if (live && token) {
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
    }
    if (
      live &&
      token &&
      keyringType &&
      (source.signerKind === 'hardware'
        ? deps.isHardwareExecutionEnabled?.() === true &&
          SUPPORTED_HARDWARE_KEYRINGS.includes(keyringType)
        : keyringType === KEYRING_CLASS.PRIVATE_KEY ||
          keyringType === KEYRING_CLASS.MNEMONIC)
    ) {
      const binding = {
        requestId,
        revision,
        accountRef: source.accountRef,
        keyringType,
      };
      const { signingKind, payload } = input;
      if (signingKind === 'eth_sendTransaction' && tx) {
        const payment = createGasPayment(
          openapiService,
          () => gasAccountService.getGasAccountSig(),
          () => {
            const chain = findChain({ id: source.chainId });
            return (
              !!chain &&
              !chain.isTestnet &&
              !RPCService.hasCustomRPC(chain.enum)
            );
          },
          source.origin,
          source.accountRef
        );
        bindTerminalPayload(
          source,
          current,
          {
            ...binding,
            signingKind,
            ...tx,
            resolveNetwork: (id: number) => resolveDappNetwork(id, payment),
          },
          keyringService,
          createHardwareKeyringExecutor
        );
      } else if (
        signingKind === 'personal_sign' ||
        signingKind === 'eth_signTypedData_v4'
      ) {
        bindTerminalPayload(
          source,
          current,
          signingKind === 'personal_sign'
            ? { ...binding, signingKind, payload }
            : { ...binding, signingKind, payload, typedDataJson },
          keyringService,
          createHardwareKeyringExecutor
        );
      }
    }
    let done = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      const request = service.getRequest(requestId);
      // getRequest can synchronously expire the token and notify again.
      if (done) return;
      if (token && request?.revision === revision) {
        if (
          request.status === 'transferring' ||
          request.status === 'signing' ||
          (request.status === 'awaitingApproval' &&
            request.activeApproval?.approvalComponent === 'TerminalReview')
        )
          return;
      }
      done = true;
      if (timeout !== undefined) clearTimeout(timeout);
      unsubscribe();
      const signed =
        !!token &&
        request?.revision === revision &&
        request.status === 'signed';
      const verified = live && settleTerminalPayload(requestId, signed);
      if (request?.settledAt === undefined) service.cancelRequest(requestId);

      // NotificationService validates and consumes its head synchronously.
      // Restore only this detached entry for that call, preserving the queue.
      notifications.approvals = [current, ...notifications.approvals];
      notifications.currentApproval = current;
      if (signed && (!live || verified)) {
        const result = notifications.resolveApprovalFor({
          approval,
          // Injected executors have no authority to issue RPC receipts.
          data: live
            ? {
                terminalSignedRequestId: requestId,
                terminalApprovalId: approval.id,
              }
            : { requestId, status: 'signed' },
        });
        if (live && !result.accepted) settleTerminalPayload(requestId, false);
        // The RPC receipt skips ethSendTransaction's normal signing cleanup.
        if (verified && result.accepted && tx) {
          const submitted = takeSubmittedTxRecord(requestId);
          if (
            submitted &&
            typeof transactionHistoryService.addTx === 'function'
          ) {
            try {
              transactionHistoryService.addTx({
                tx: {
                  rawTx: submitted.rawTx as any,
                  createdAt: Date.now(),
                  isCompleted: false,
                  hash: submitted.hash,
                  failed: false,
                },
                explain: undefined as any,
                actionData: undefined as any,
                origin: source.origin,
                isDropFailed: true,
                isReplacement: true,
              });
              const chain = findChain({ id: submitted.rawTx.chainId });
              if (
                chain?.enum &&
                typeof transactionWatchService?.addTx === 'function'
              ) {
                transactionWatchService.addTx(
                  `${submitted.rawTx.from}_${submitted.rawTx.nonce}_${chain.enum}`,
                  {
                    nonce: submitted.rawTx.nonce,
                    hash: submitted.hash,
                    chain: chain.enum,
                  }
                );
              }
            } catch {
              // History recording must not roll back an already broadcast tx.
            }
          }
          if (current.signingTxId)
            transactionHistoryService.removeSigningTx(current.signingTxId);
        } else if (
          verified &&
          result.accepted &&
          typeof signTextHistoryService?.createHistory === 'function'
        ) {
          try {
            if (input.signingKind === 'personal_sign') {
              signTextHistoryService.createHistory({
                address: source.accountRef,
                origin: source.origin,
                text: input.payload.message,
                type: 'personalSign',
              });
            } else if (
              input.signingKind === 'eth_signTypedData_v4' &&
              typeof typedDataJson === 'string'
            ) {
              signTextHistoryService.createHistory({
                address: source.accountRef,
                origin: source.origin,
                text: typedDataJson,
                type: 'ethSignTypedDataV4',
              });
            }
          } catch {
            // History recording must not roll back an already completed signature.
          }
        }
      } else {
        void notifications.rejectApprovalFor({
          approval,
          error: request?.outcomeReason ?? request?.status ?? 'cancelled',
          stay: true,
        });
      }
    };
    const unsubscribe = service.subscribe(settle);
    if (token)
      timeout = setTimeout(settle, Math.max(0, token.expiresAt - Date.now()));
    settle();
    if (!token || done) return;
    const { handoffId } = token;
    return {
      requestId,
      handoffId,
      route: '/security/signatures?handoffId=' + encodeURIComponent(handoffId),
    };
  }

  return { handoffCurrentApproval };
}

// Gate live hardware execution in production until dedicated USB/QR waiting UI
// is implemented. Hardware adapter E2E tests opt in explicitly.
let hardwareExecutionEnabled = false;

export function setTerminalHardwareExecutionEnabledForTesting(
  enabled: boolean
) {
  hardwareExecutionEnabled = enabled;
}

export const popupHandoffBridge = createPopupHandoffBridge({
  service: terminalSigningService,
  notificationService,
  isHardwareExecutionEnabled: () => hardwareExecutionEnabled,
  getCurrentAccount(origin) {
    if (!keyringService.isUnlocked()) return;
    const current = preferenceService.getCurrentAccount();
    if (!current || !preferenceService.store.isEnabledDappAccount)
      return current;
    return permissionService.getWithoutUpdate(origin)?.account ?? current;
  },
  getSiteChainId(origin) {
    const site = permissionService.getWithoutUpdate(origin);
    if (!site?.isConnected || permissionService.isInternalOrigin(origin))
      return;
    return findChain({ enum: site.chain })?.id;
  },
  selectSite(origin) {
    // The session bridge starts without a site. Bind its permission and chain
    // invalidation listeners to the verified DApp before submitting.
    const site = permissionService.getWithoutUpdate(origin);
    const chain = site && findChain({ enum: site.chain });
    if (!chain) throw new Error('Missing connected chain');
    eventBus.emit('rabby:chainChanged', {
      origin,
      chain,
      preserveSameSession: true,
    });
  },
});
