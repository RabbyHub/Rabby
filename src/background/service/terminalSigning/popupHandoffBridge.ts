import { KEYRING_CLASS } from 'consts';
import eventBus from '@/eventBus';
import { findChain } from '@/utils/chain';
import { parseTypedDataJson } from '@/background/utils/typedDataTypes';
import {
  keyringService,
  notificationService,
  permissionService,
  preferenceService,
} from '../index';
import type { Approval, ApprovalKind, ApprovalRef } from '../notification';
import type { Account } from '../preference';
import { terminalSigningService } from './service';
import type { TerminalSigningService } from './service';
import { saveTerminalDisplayPayload } from './displayPayloadStore';
import {
  bindTerminalPayload,
  settleTerminalPayload,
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
}

interface PopupRef {
  approvalId: string;
  approvalComponent: ApprovalKind;
}

function signingInput(
  { data }: Approval,
  deps: Dependencies
): TerminalSigningInput | undefined {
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

  const hardware = Object.values(KEYRING_CLASS.HARDWARE).some(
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
      if (
        params.method !== 'eth_sendTransaction' ||
        first?.from?.toLowerCase() !== accountRef ||
        (first.chainId != null && Number(first.chainId) !== chainId) ||
        first.authorizationList ||
        first.calls
      )
        return;
      const { to, data, nonce, maxFeePerGas } = first;
      const rawValue = first.value;
      const value =
        rawValue == null || rawValue === '' || rawValue === '0x'
          ? '0x0'
          : String(rawValue);
      return {
        ...context,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId,
          to,
          value,
          data: data === '' ? undefined : data,
          nonce: nonce == null || nonce === '' ? undefined : Number(nonce),
          maxFeePerGas:
            maxFeePerGas == null || maxFeePerGas === '' || maxFeePerGas === '0x'
              ? undefined
              : String(maxFeePerGas),
        },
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
        agentSelfSigning: actions.some((a) => /agentSelfSigning$/i.test(a)),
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
      service.listRequests().some((request) => request.settledAt === undefined)
    )
      return;

    const approval: ApprovalRef = {
      id: ref.approvalId,
      component: ref.approvalComponent,
    };
    let source: TerminalSigningRequestView;
    let input: TerminalSigningInput | undefined;
    const keyringType = current.data.account?.type;
    const typedDataJson = current.data.params?.data?.[1];
    try {
      input = signingInput(current, deps);
      if (!input) return;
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
      } else if (input.signingKind === 'eth_sendTransaction') {
        const rawTx = current.data.params?.data?.[0] || {};
        saveTerminalDisplayPayload(requestId, {
          kind: 'eth_sendTransaction',
          tx: {
            from: source.accountRef,
            to: input.payload.to,
            value: input.payload.value,
            data: input.payload.data,
            nonce:
              rawTx.nonce != null ? String(rawTx.nonce) : undefined,
            gas: rawTx.gas != null ? String(rawTx.gas) : undefined,
            gasPrice:
              rawTx.gasPrice != null ? String(rawTx.gasPrice) : undefined,
            maxFeePerGas: input.payload.maxFeePerGas,
            maxPriorityFeePerGas:
              rawTx.maxPriorityFeePerGas != null
                ? String(rawTx.maxPriorityFeePerGas)
                : undefined,
          },
        });
      }
    }
    if (
      live &&
      token &&
      source.signerKind === 'software' &&
      (input.signingKind === 'personal_sign' ||
        input.signingKind === 'eth_signTypedData_v4') &&
      (keyringType === KEYRING_CLASS.PRIVATE_KEY ||
        keyringType === KEYRING_CLASS.MNEMONIC)
    ) {
      const binding = {
        requestId,
        revision,
        accountRef: source.accountRef,
        keyringType,
      };
      const { signingKind, payload } = input;
      bindTerminalPayload(
        source,
        current,
        signingKind === 'personal_sign'
          ? { ...binding, signingKind, payload }
          : { ...binding, signingKind, payload, typedDataJson },
        keyringService
      );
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

export const popupHandoffBridge = createPopupHandoffBridge({
  service: terminalSigningService,
  notificationService,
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
    eventBus.emit('rabby:chainChanged', { origin, chain });
  },
});
