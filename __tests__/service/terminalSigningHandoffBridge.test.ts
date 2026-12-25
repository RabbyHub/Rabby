import { EventEmitter } from 'events';

const mockWindows = new EventEmitter();
const mockOpen = jest.fn();
jest.mock('webextension-polyfill', () => ({
  __esModule: true,
  default: {
    action: { setBadgeText: jest.fn(), setBadgeBackgroundColor: jest.fn() },
    windows: { update: jest.fn() },
  },
}));
jest.mock('background/webapi', () => ({
  winMgr: { event: mockWindows, openNotification: mockOpen, remove: jest.fn() },
}));
jest.mock('consts', () => ({
  KEYRING_CLASS: {
    HARDWARE: {
      LEDGER: 'Ledger',
      TREZOR: 'Trezor Hardware',
      ONEKEY: 'Onekey Hardware',
      GRIDPLUS: 'GridPlus Hardware',
      BITBOX02: 'BitBox02 Hardware',
      IMKEY: 'imKey Hardware',
      KEYSTONE: 'QR Hardware Wallet Device',
    },
    PRIVATE_KEY: 'Simple Key Pair',
    MNEMONIC: 'HD Key Tree',
  },
}));
jest.mock('@/utils/env', () => ({ isManifestV3: true }));
jest.mock('@/utils/chain', () => ({ findChain: () => ({ id: 1 }) }));
jest.mock('@/background/service/openapi', () => ({}));
jest.mock('@/background/service/transactionHistory', () => ({
  addSigningTx: () => 'tx-id',
  removeSigningTx: jest.fn(),
  removeAllSigningTx: jest.fn(),
}));
jest.mock('@/background/service/index', () => ({
  notificationService: jest.requireActual('@/background/service/notification')
    .default,
  preferenceService: { getCurrentAccount: jest.fn(), store: {} },
  permissionService: {
    isInternalOrigin: () => false,
    getWithoutUpdate: () => ({ isConnected: true, chain: 'ETH' }),
  },
  keyringService: { isUnlocked: () => true },
}));

import eventBus from '@/eventBus';
import { preferenceService } from '@/background/service';
import notificationService from '@/background/service/notification';
import type { ApprovalKind } from '@/background/service/notification';
import {
  createPopupHandoffBridge,
  popupHandoffBridge,
} from '@/background/service/terminalSigning/popupHandoffBridge';
import { attachTerminalSigningSessionBridge } from '@/background/service/terminalSigning/sessionBridge';
import {
  bindApprovalCallerSurface,
  enforceTerminalPrePopupGuard,
  isTerminalWebsiteSender,
} from '@/background/service/terminalSigning/websiteGuard';
import {
  TerminalSigningService,
  terminalSigningService,
  createSoftwareSignerExecutor,
  cloneTerminalAllowlist,
  TERMINAL_FIXTURE_ALLOWLIST,
} from '@/background/service/terminalSigning';

const origin = 'https://example.org';
const account = {
  address: '0x' + 'AB'.repeat(20),
  type: 'Simple Key Pair',
  brandName: 'Private Key',
};
const address = account.address.toLowerCase();
const message = { method: 'personal_sign', data: ['Read this', address] };

async function setup(
  service = new TerminalSigningService(),
  component: ApprovalKind = 'SignText',
  params: { method: string; data: unknown[] } = message
) {
  const response = notificationService
    .requestApproval({
      origin,
      account,
      approvalComponent: component,
      params: { ...params, session: { origin } },
    })
    .catch((error) => error);
  await Promise.resolve();
  await Promise.resolve();
  const id = notificationService.getApproval()!.id;
  const approval = { id, component };
  const ref = { approvalId: id, approvalComponent: component };
  const resolve = jest.spyOn(notificationService, 'resolveApprovalFor');
  const reject = jest.spyOn(notificationService, 'rejectApprovalFor');
  const bridge = createPopupHandoffBridge({
    service,
    notificationService,
    getCurrentAccount: () => account,
    getSiteChainId: () => 1,
  });
  const start = () => bridge.handoffCurrentApproval(ref)!;
  const claim = () => service.claimHandoff(start().handoffId)!.activeApproval!;
  const expectRejected = () => {
    expect(resolve).not.toHaveBeenCalled();
    expect(reject).toHaveBeenCalledTimes(1);
    expect(reject).toHaveBeenCalledWith(expect.objectContaining({ approval }));
  };
  return {
    bridge,
    ref,
    approval,
    service,
    start,
    claim,
    resolve,
    reject,
    expectRejected,
    response,
  };
}

beforeEach(() => {
  mockOpen.mockReset().mockResolvedValueOnce(42).mockResolvedValue(43);
});
afterEach(async () => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  await notificationService.clear();
  notificationService.unLock();
  notificationService.dappManager.clear();
});

it('requires both identities and ignores stale and missing approvals', async () => {
  const { bridge, ref, service, resolve, reject } = await setup();
  expect(
    bridge.handoffCurrentApproval({ ...ref, approvalId: 'wrong' })
  ).toBeUndefined();
  expect(
    bridge.handoffCurrentApproval({ ...ref, approvalComponent: 'SignTx' })
  ).toBeUndefined();
  await notificationService.clear();
  expect(bridge.handoffCurrentApproval(ref)).toBeUndefined();
  expect(service.listRequests()).toEqual([]);
  expect(resolve).not.toHaveBeenCalled();
  expect(reject).not.toHaveBeenCalled();
});

it('does not transfer Connect even with an exact match', async () => {
  const { start, service, ref } = await setup(undefined, 'Connect');
  expect(start()).toBeUndefined();
  expect(service.listRequests()).toEqual([]);
  expect(notificationService.getApproval()?.id).toBe(ref.approvalId);
});

it('binds the singleton to the connected site and expires it on permission changes', async () => {
  const { ref, expectRejected } = await setup(terminalSigningService);
  jest.mocked(preferenceService.getCurrentAccount).mockReturnValue(account);
  const getSiteContext = jest.fn(() => ({ chainId: 1 }));
  const dispose = attachTerminalSigningSessionBridge({
    service: terminalSigningService,
    eventBus,
    keyringService: Object.assign(new EventEmitter(), {
      isUnlocked: () => true,
    }),
    preferenceService,
    getSiteContext,
  });
  try {
    const result = popupHandoffBridge.handoffCurrentApproval(ref)!;
    expect(getSiteContext).toHaveBeenCalledWith(origin);
    getSiteContext.mockReturnValue({ chainId: 10 });
    eventBus.emit('broadcastToUI', {
      method: 'storeChanged',
      params: { bgStoreName: 'permission' },
    });
    expect(
      terminalSigningService.claimHandoff(result.handoffId)
    ).toBeUndefined();
    expectRejected();
  } finally {
    dispose();
    terminalSigningService.resetForTesting();
  }
});

it('refuses a mismatched sender or chain before submission', async () => {
  const { start, service, ref } = await setup(undefined, 'SignTx', {
    method: 'eth_sendTransaction',
    data: [{ from: address, chainId: 10, to: address }],
  });
  expect(start()).toBeUndefined();
  const tx = notificationService.getApproval()!.data.params!.data[0];
  tx.chainId = 1;
  tx.from = '0x' + '12'.repeat(20);
  expect(start()).toBeUndefined();
  expect(service.listRequests()).toEqual([]);
  expect(notificationService.getApproval()?.id).toBe(ref.approvalId);
});

it('binds the URL and the terminal rejection to the original popup', async () => {
  const { start, service, expectRejected, response } = await setup();
  const { requestId, handoffId, route } = start();
  expect(route).toBe(
    '/security/signatures?handoffId=' + encodeURIComponent(handoffId)
  );
  expect(service.getRequest(requestId)).toMatchObject({
    status: 'transferring',
    accountRef: address,
    origin,
    chainId: 1,
    scope: 'external',
    operation: 'personal_sign',
    summary: { description: '"Read this"' },
  });
  expect(start()).toBeUndefined();
  const ref = service.claimHandoff(handoffId)!.activeApproval!;
  expect(ref.approvalComponent).toBe('TerminalReview');
  expect(service.claimHandoff(handoffId)).toBeUndefined();
  expect(await service.decideApproval(ref, 'reject')).toBe(true);
  expect(await response).toMatchObject({ code: 4001 });
  service.resetForTesting();
  expectRejected();
});

it('rejects dryRun even after an accepted confirm', async () => {
  const { service, claim, expectRejected } = await setup();
  const ref = claim();
  expect(await service.decideApproval(ref, 'confirm')).toBe(true);
  expect(service.getRequest(ref.requestId)).toMatchObject({
    status: 'unavailable',
    outcomeReason: 'dryRun',
  });
  expectRejected();
});

it('resolves only a signed result once with the exact approval', async () => {
  const sign = jest.fn(async () => ({ signature: 'test-receipt' }));
  const { service, claim, resolve, reject, approval, response } = await setup(
    new TerminalSigningService(createSoftwareSignerExecutor(sign))
  );
  const ref = claim();
  expect(await service.decideApproval(ref, 'confirm')).toBe(true);
  const data = { requestId: ref.requestId, status: 'signed' };
  expect(await response).toEqual(data);
  expect(await service.decideApproval(ref, 'confirm')).toBe(false);
  service.resetForTesting();
  expect(sign).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledWith({ approval, data });
  expect(reject).not.toHaveBeenCalled();
});

it.each(['transferring', 'awaitingApproval', 'signing'])(
  'rejects on lock during %s and ignores late results',
  async (phase) => {
    const { start, service, expectRejected } = await setup(
      new TerminalSigningService({ execute: async () => 'signed' })
    );
    const { requestId, handoffId } = start();
    const ref =
      phase === 'transferring'
        ? undefined
        : service.claimHandoff(handoffId)!.activeApproval;
    const pending =
      phase === 'signing' && service.decideApproval(ref!, 'confirm');
    service.onSessionBoundary({
      locked: true,
      accountRef: address,
      chainId: 1,
    });
    await pending;
    expect(service.getRequest(requestId)?.status).toBe(
      phase === 'signing' ? 'sealed' : 'expired'
    );
    expect(service.claimHandoff(handoffId)).toBeUndefined();
    expectRejected();
  }
);

it('removes the legacy authority before the popup closes and preserves the next queued approval', async () => {
  const { start, service, approval, response } = await setup();
  const next = notificationService.requestApproval({
    origin,
    account,
    approvalComponent: 'SignText',
    params: { ...message, session: { origin } },
  });
  const second = notificationService.approvals[1];
  const { requestId } = start();
  mockWindows.emit('windowRemoved', 42, true);
  expect(
    notificationService.resolveApprovalFor({ approval, data: 'stale' }).accepted
  ).toBe(false);
  expect(
    (await notificationService.rejectApprovalFor({ approval })).accepted
  ).toBe(false);
  expect(service.cancelRequest(requestId)).toBe(true);
  expect(await response).toMatchObject({ code: 4001 });
  expect(notificationService.getApproval()).toBe(second);
  expect(notificationService.notifiWindowId).toBe(43);
  notificationService.resolveApprovalFor({
    approval: { id: second.id, component: 'SignText' },
    data: 'second',
  });
  expect(await next).toBe('second');
});

it.each(['timeout', 'policy change'])(
  'revokes an unclaimed token on %s',
  async (reason) => {
    jest.useFakeTimers();
    const { start, service, expectRejected } = await setup();
    const { handoffId, requestId } = start();
    if (reason === 'timeout') jest.advanceTimersByTime(30000);
    else service.updateAllowlist(cloneTerminalAllowlist());
    expect(service.claimHandoff(handoffId)).toBeUndefined();
    expect(service.getRequest(requestId)?.status).toBe('cancelled');
    expectRejected();
  }
);

it('rejects an immediately blocked transaction without issuing a token', async () => {
  const { start, service, expectRejected } = await setup(
    new TerminalSigningService(undefined, TERMINAL_FIXTURE_ALLOWLIST),
    'SignTx',
    {
      method: 'eth_sendTransaction',
      data: [{ from: address, chainId: '0x1', to: '0x' + 'dd'.repeat(20) }],
    }
  );
  expect(start()).toBeUndefined();
  expect(service.listRequests()[0].status).toBe('blocked');
  expectRejected();
});

it('keeps an agent grant high risk and fails closed on an uncertain result', async () => {
  const { claim, service, expectRejected } = await setup(
    new TerminalSigningService({ execute: async () => 'uncertain' }),
    'SignTypedData',
    {
      method: 'eth_signTypedData_v4',
      data: [
        address,
        JSON.stringify({
          domain: { name: 'Trading', chainId: 1 },
          primaryType: 'ApproveAgent',
          message: { agent: address },
        }),
      ],
    }
  );
  const ref = claim();
  expect(service.getRequest(ref.requestId)).toMatchObject({
    riskLevel: 'high',
    policyDecision: 'review',
  });
  await service.decideApproval(ref, 'confirm');
  expectRejected();
});

it('hands off eth_sendTransaction when DApp omits chainId and sends empty 0x value', async () => {
  const { claim, service } = await setup(undefined, 'SignTx', {
    method: 'eth_sendTransaction',
    data: [
      {
        from: address,
        to: '0x' + 'aa'.repeat(20),
        value: '0x',
        data: '0x69328dec',
      },
    ],
  });
  const ref = claim();
  expect(service.getRequest(ref.requestId)).toMatchObject({
    signingKind: 'eth_sendTransaction',
    chainId: 1,
    status: 'awaitingApproval',
  });
});

it('supports concurrent TerminalReview handoffs, out-of-order approval, and signing mutual exclusion', async () => {
  let releaseFirstConfirm!: (value: 'signed') => void;
  let calls = 0;
  const service = new TerminalSigningService({
    execute: () => {
      calls += 1;
      if (calls === 1) {
        return new Promise<'signed'>((resolve) => {
          releaseFirstConfirm = resolve;
        });
      }
      return Promise.resolve('signed');
    },
  });
  const txParams = {
    method: 'eth_sendTransaction',
    data: [
      {
        from: address,
        to: '0x' + 'aa'.repeat(20),
        value: '0x0',
        data: '0x69328dec',
      },
    ],
  };

  // Hand off request #1 and claim into TerminalReview
  const first = await setup(service, 'SignTx', txParams);
  const ref1 = first.claim();
  expect(service.getRequest(ref1.requestId)?.status).toBe('awaitingApproval');

  // Hand off identical request #2 while request #1 is still awaitingApproval
  const response2 = notificationService.requestApproval({
    approvalComponent: 'SignTx',
    origin: 'https://dapp.example',
    account,
    params: {
      ...txParams,
      session: { origin: 'https://dapp.example', isFromRabby: false },
    },
  });
  await Promise.resolve();
  const approval2 = notificationService.getApproval()!;
  const handoff2 = first.bridge.handoffCurrentApproval({
    approvalId: approval2.id,
    approvalComponent: 'SignTx',
  });
  expect(handoff2).toBeDefined();
  const ref2 = service.claimHandoff(handoff2!.handoffId)!.activeApproval!;
  expect(ref2.requestId).not.toBe(ref1.requestId);
  expect(service.getRequest(ref1.requestId)?.status).toBe('awaitingApproval');
  expect(service.getRequest(ref2.requestId)?.status).toBe('awaitingApproval');

  // Confirm request #2 first (out-of-order). While #2 is signing, #1 cannot enter signing.
  const confirm2 = service.decideApproval(ref2, 'confirm');
  expect(service.getRequest(ref2.requestId)?.status).toBe('signing');
  expect(await service.decideApproval(ref1, 'confirm')).toBe(false);
  expect(service.getRequest(ref1.requestId)?.status).toBe('awaitingApproval');

  // Complete #2, then confirm #1 independently.
  releaseFirstConfirm('signed');
  expect(await confirm2).toBe(true);
  expect(await response2).toEqual({
    requestId: ref2.requestId,
    status: 'signed',
  });

  expect(await service.decideApproval(ref1, 'confirm')).toBe(true);
  expect(await first.response).toEqual({
    requestId: ref1.requestId,
    status: 'signed',
  });
});

describe('websiteGuard runtime detection and pre-popup enforcement', () => {
  const terminalUrl =
    'chrome-extension://acmacodkjbdgmoleebolmdjonilkdbch/terminal.html';

  it('verifies embedded terminal.html iframes strictly from trusted MessageSender', () => {
    expect(
      isTerminalWebsiteSender(
        {
          url: 'https://app.aave.com/',
          frameId: 7,
          tab: { url: `${terminalUrl}#/dapps/aave` },
        },
        terminalUrl
      )
    ).toBe(true);
    // Normal browser tab on the same origin must never be treated as terminalWebsite
    expect(
      isTerminalWebsiteSender(
        {
          url: 'https://app.aave.com/',
          frameId: 7,
          tab: { url: 'https://app.aave.com/' },
        },
        terminalUrl
      )
    ).toBe(false);
    // Top-level terminal.html (frameId 0), popup.html, or another extension ID
    expect(
      isTerminalWebsiteSender(
        {
          url: 'https://app.aave.com/',
          frameId: 0,
          tab: { url: `${terminalUrl}#/dapps/aave` },
        },
        terminalUrl
      )
    ).toBe(false);
    expect(
      isTerminalWebsiteSender(
        {
          url: 'https://app.aave.com/',
          frameId: 2,
          tab: {
            url:
              'chrome-extension://acmacodkjbdgmoleebolmdjonilkdbch/popup.html',
          },
        },
        terminalUrl
      )
    ).toBe(false);
    expect(
      isTerminalWebsiteSender(
        {
          url: 'https://app.aave.com/',
          frameId: 2,
          tab: {
            url:
              'chrome-extension://otherextensionid/terminal.html#/dapps/aave',
          },
        },
        terminalUrl
      )
    ).toBe(false);
    expect(
      isTerminalWebsiteSender(
        {
          url: `${terminalUrl}#/dapps/aave`,
          frameId: 2,
          tab: { url: `${terminalUrl}#/dapps/aave` },
        },
        terminalUrl
      )
    ).toBe(false);
  });

  it('blocks disallowed terminalWebsite signing kinds pre-popup, records blocked history, and leaves active approvals intact', () => {
    const service = new TerminalSigningService(undefined, {
      ...cloneTerminalAllowlist(),
      websiteRules: {
        'https://app.aave.com': {
          label: 'Aave',
          allowedKinds: [
            'eth_sendTransaction',
            'erc20_approve',
            'eth_signTypedData_v4',
          ],
          allowFastSign: false,
        },
      },
    });
    const saveDisplayPayload = jest.fn();
    // Seed an existing active approval to verify pre-popup block does not disturb it.
    const existing = service.submitRequest({
      origin: 'https://other.example',
      scope: 'external',
      callerSurface: 'browserDapp',
      chainId: 1,
      accountRef: address,
      signerKind: 'software',
      signingKind: 'personal_sign',
      payload: { chainId: 1, message: 'Keep me alive' },
    });
    expect(existing.status).toBe('awaitingApproval');

    // Aave in Websites Guard Mode forbids personal_sign -> blocked pre-popup.
    const blocked = enforceTerminalPrePopupGuard(
      {
        approvalType: 'SignText',
        method: 'personal_sign',
        params: ['Compromised Aave sign-in', address],
        origin: 'https://app.aave.com',
        account,
        chainId: 1,
        callerSurface: 'terminalWebsite',
      },
      { service, saveDisplayPayload }
    );
    expect(blocked.blocked).toBe(true);
    expect(blocked.reason).toBe('websiteKindForbidden');
    expect(blocked.request).toMatchObject({
      origin: 'https://app.aave.com',
      callerSurface: 'terminalWebsite',
      status: 'blocked',
      policyDecision: 'deny',
      allowlistMatch: 'blocked',
      policyReasons: ['websiteKindForbidden'],
    });
    expect(saveDisplayPayload).toHaveBeenCalledWith(
      blocked.request!.requestId,
      {
        kind: 'personal_sign',
        message: 'Compromised Aave sign-in',
      }
    );
    // Existing approval stays untouched
    expect(service.getRequest(existing.requestId)?.status).toBe(
      'awaitingApproval'
    );

    // Same origin from a normal browser tab is NOT blocked by websiteRules
    const browserAllowed = enforceTerminalPrePopupGuard(
      {
        approvalType: 'SignText',
        method: 'personal_sign',
        params: ['Normal tab message', address],
        origin: 'https://app.aave.com',
        account,
        chainId: 1,
        callerSurface: 'browserDapp',
      },
      { service, saveDisplayPayload }
    );
    expect(browserAllowed.blocked).toBe(false);

    // Allowed kind on Aave inside Websites passes pre-popup guard (proceeds to manual review)
    const txAllowed = enforceTerminalPrePopupGuard(
      {
        approvalType: 'SignTx',
        method: 'eth_sendTransaction',
        params: [
          {
            from: address,
            chainId: '0x1',
            to: '0x' + '11'.repeat(20),
            value: '0x0',
          },
        ],
        origin: 'https://app.aave.com',
        account,
        chainId: 1,
        callerSurface: 'terminalWebsite',
      },
      { service, saveDisplayPayload }
    );
    expect(txAllowed.blocked).toBe(false);
  });

  it('blocks universal blockedAddresses pre-popup for browserDapp and carries bound terminalWebsite surface across popup handoff', async () => {
    const blockedAddr = '0x' + 'dd'.repeat(20);
    const service = new TerminalSigningService(undefined, {
      ...cloneTerminalAllowlist(),
      blockedAddresses: [blockedAddr],
      websiteRules: {
        'https://app.aave.com': {
          label: 'Aave',
          allowedKinds: [
            'eth_sendTransaction',
            'erc20_approve',
            'eth_signTypedData_v4',
          ],
          allowFastSign: false,
        },
      },
    });
    const saveDisplayPayload = jest.fn();

    const blocked = enforceTerminalPrePopupGuard(
      {
        approvalType: 'SignTx',
        method: 'eth_sendTransaction',
        params: [
          {
            from: address,
            chainId: '0x1',
            to: blockedAddr,
            value: '0x0',
          },
        ],
        origin: 'https://random-dapp.example',
        account,
        chainId: 1,
        callerSurface: 'browserDapp',
      },
      { service, saveDisplayPayload }
    );
    expect(blocked.blocked).toBe(true);
    expect(blocked.reason).toBe('blockedTarget');
    expect(blocked.request?.status).toBe('blocked');
    expect(saveDisplayPayload).toHaveBeenCalledTimes(1);

    // Bound terminalWebsite surface on approvalData flows cleanly through popupHandoffBridge
    const aaveOrigin = 'https://app.aave.com';
    const approvalData = {
      approvalComponent: 'SignTx' as const,
      origin: aaveOrigin,
      account,
      params: {
        method: 'eth_sendTransaction',
        data: [
          {
            from: address,
            chainId: '0x1',
            to: '0x' + '22'.repeat(20),
            value: '0x0',
          },
        ],
        session: { origin: aaveOrigin, isFromRabby: false },
      },
    };
    bindApprovalCallerSurface(approvalData, 'terminalWebsite');
    const pendingApproval = notificationService.requestApproval(approvalData);
    await Promise.resolve();
    const current = notificationService.getApproval()!;
    const bridge = createPopupHandoffBridge({
      service,
      notificationService,
      getCurrentAccount: () => account,
      getSiteChainId: () => 1,
    });
    const handoff = bridge.handoffCurrentApproval({
      approvalId: current.id,
      approvalComponent: 'SignTx',
    });
    expect(handoff).toBeDefined();
    const claimed = service.claimHandoff(handoff!.handoffId)!;
    expect(claimed).toMatchObject({
      origin: aaveOrigin,
      callerSurface: 'terminalWebsite',
      allowlistMatch: 'matched',
      policyDecision: 'review',
      policyReasons: ['websiteGuardPassed'],
    });
    await service.decideApproval(claimed.activeApproval!, 'reject');
    await expect(pendingApproval).rejects.toBeDefined();
  });

  it('hands off eth_signTypedData, eth_signTypedData_v1 and eth_signTypedData_v3, enforces hardware limits, and blocks Guard Mode downgrades', async () => {
    const service = new TerminalSigningService(undefined, {
      ...cloneTerminalAllowlist(),
      websiteRules: {
        'https://app.aave.com': {
          label: 'Aave',
          allowedKinds: ['eth_sendTransaction', 'eth_signTypedData_v4'],
          allowFastSign: false,
        },
      },
    });
    const saveDisplayPayload = jest.fn();
    const v1Fields = [
      { type: 'string', name: 'Message', value: 'Legacy V1 login' },
    ];
    const v3Json = JSON.stringify({
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ],
        Mail: [{ name: 'contents', type: 'string' }],
      },
      primaryType: 'Mail',
      domain: { name: 'Legacy Mail', chainId: 1 },
      message: { contents: 'Legacy V3 message' },
    });

    // Guard Mode blocks V1 and V3 downgrade attempts on a V4-only site pre-popup
    for (const [method, params, expectedKind, expectedJson] of [
      [
        'eth_signTypedData',
        [v1Fields, address],
        'eth_signTypedData_v1',
        JSON.stringify(v1Fields),
      ],
      [
        'eth_signTypedData_v1',
        [v1Fields, address],
        'eth_signTypedData_v1',
        JSON.stringify(v1Fields),
      ],
      [
        'eth_signTypedData_v3',
        [address, v3Json],
        'eth_signTypedData_v3',
        v3Json,
      ],
    ] as const) {
      const blocked = enforceTerminalPrePopupGuard(
        {
          approvalType: 'SignTypedData',
          method,
          params: [...params],
          origin: 'https://app.aave.com',
          account,
          chainId: 1,
          callerSurface: 'terminalWebsite',
        },
        { service, saveDisplayPayload }
      );
      expect(blocked.blocked).toBe(true);
      expect(blocked.reason).toBe('websiteKindForbidden');
      expect(blocked.request?.signingKind).toBe(expectedKind);
      expect(saveDisplayPayload).toHaveBeenCalledWith(
        blocked.request!.requestId,
        { kind: expectedKind, typedDataJson: expectedJson }
      );
    }

    // Software handoff succeeds for eth_signTypedData (unversioned V1), V1, and V3
    for (const [method, params, expectedKind] of [
      ['eth_signTypedData', [v1Fields, address], 'eth_signTypedData_v1'],
      ['eth_signTypedData_v1', [v1Fields, address], 'eth_signTypedData_v1'],
      ['eth_signTypedData_v3', [address, v3Json], 'eth_signTypedData_v3'],
    ] as const) {
      const pending = notificationService.requestApproval({
        approvalComponent: 'SignTypedData',
        origin: 'https://legacy.example',
        account,
        params: {
          method,
          data: [...params],
          session: { origin: 'https://legacy.example', isFromRabby: false },
        },
      });
      await Promise.resolve();
      const current = notificationService.getApproval()!;
      const bridge = createPopupHandoffBridge({
        service,
        notificationService,
        getCurrentAccount: () => account,
        getSiteChainId: () => 1,
      });
      const handoff = bridge.handoffCurrentApproval({
        approvalId: current.id,
        approvalComponent: 'SignTypedData',
      });
      expect(handoff).toBeDefined();
      const claimed = service.claimHandoff(handoff!.handoffId)!;
      expect(claimed.signingKind).toBe(expectedKind);
      expect(claimed.operation).toBe(expectedKind);
      await service.decideApproval(claimed.activeApproval!, 'reject');
      await expect(pending).rejects.toBeDefined();
    }

    // Hardware wallet: Ledger rejects V3 and V1; Trezor accepts V3 and rejects V1
    const ledgerAccount = {
      address,
      type: 'Ledger',
      brandName: 'Ledger',
    };
    const trezorAccount = {
      address,
      type: 'Trezor Hardware',
      brandName: 'Trezor',
    };
    for (const [hwAccount, method, params, shouldHandoff] of [
      [ledgerAccount, 'eth_signTypedData_v1', [v1Fields, address], false],
      [ledgerAccount, 'eth_signTypedData_v3', [address, v3Json], false],
      [trezorAccount, 'eth_signTypedData_v1', [v1Fields, address], false],
      [trezorAccount, 'eth_signTypedData_v3', [address, v3Json], true],
    ] as const) {
      const pending = notificationService.requestApproval({
        approvalComponent: 'SignTypedData',
        origin: 'https://legacy.example',
        account: hwAccount,
        params: {
          method,
          data: [...params],
          session: { origin: 'https://legacy.example', isFromRabby: false },
        },
      });
      await Promise.resolve();
      const current = notificationService.getApproval()!;
      const bridge = createPopupHandoffBridge({
        service,
        notificationService,
        getCurrentAccount: () => hwAccount,
        getSiteChainId: () => 1,
      });
      const handoff = bridge.handoffCurrentApproval({
        approvalId: current.id,
        approvalComponent: 'SignTypedData',
      });
      if (!shouldHandoff) {
        expect(handoff).toBeUndefined();
        void notificationService.rejectApprovalFor({
          approval: { id: current.id, component: 'SignTypedData' },
          error: 'cleanup',
        });
      } else {
        expect(handoff).toBeDefined();
        const claimed = service.claimHandoff(handoff!.handoffId)!;
        expect(claimed.signingKind).toBe('eth_signTypedData_v3');
        await service.decideApproval(claimed.activeApproval!, 'reject');
      }
      await expect(pending).rejects.toBeDefined();
    }
  });
});
