import {
  attachTerminalSigningHistoryPersistence,
  loadTerminalSigningHistory,
  MAX_PERSISTED_DISPLAY_PAYLOAD_CHARS,
  MAX_TERMINAL_SIGNING_HISTORY,
  TERMINAL_SIGNING_HISTORY_STORAGE_KEY,
} from '@/background/service/terminalSigning/historyStore';
import type { TerminalHistoryStorage } from '@/background/service/terminalSigning/historyStore';
import type { TerminalDisplayPayload } from '@/background/service/terminalSigning/displayPayloadStore';
import { TerminalSigningService } from '@/background/service/terminalSigning/service';
import type {
  TerminalSignerExecutor,
  TerminalSigningInput,
} from '@/background/service/terminalSigning/types';

const ACCOUNT = '0x1111111111111111111111111111111111111111';
const ORIGIN = 'https://app.aave.com';

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function createMemoryStorage(
  initial: Record<string, unknown> = {}
): TerminalHistoryStorage & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = { ...initial };
  return {
    data,
    async get(key: string) {
      return key in data ? { [key]: cloneJson(data[key]) } : {};
    },
    async set(items: Record<string, unknown>) {
      for (const [key, value] of Object.entries(items)) {
        data[key] = cloneJson(value);
      }
    },
  };
}

function makePersonalSignInput(message = 'Hello Rabby'): TerminalSigningInput {
  return {
    origin: ORIGIN,
    scope: 'external',
    accountRef: ACCOUNT,
    chainId: 1,
    signerKind: 'software',
    approvalComponent: 'TerminalReview',
    signingKind: 'personal_sign',
    payload: {
      chainId: 1,
      message,
    },
  };
}

describe('terminalSigning historyStore', () => {
  it('persists settled non-fixture requests and displayPayloads across SW restarts', async () => {
    const storage = createMemoryStorage();
    const displayMap1 = new Map<string, TerminalDisplayPayload>();
    const liveExecutor: TerminalSignerExecutor = {
      execute: async () => 'signed',
    };

    const service1 = new TerminalSigningService(liveExecutor);
    service1.onSessionBoundary({
      locked: false,
      accountRef: ACCOUNT,
      chainId: 1,
    });
    const persistence1 = await attachTerminalSigningHistoryPersistence({
      service: service1,
      storage,
      getDisplayPayload: (id) => displayMap1.get(id),
      saveDisplayPayload: (id, payload) => displayMap1.set(id, payload),
    });

    // 1. Signed request with personal_sign display payload
    const signedReq = service1.submitRequest(makePersonalSignInput('Sign me'));
    displayMap1.set(signedReq.requestId, {
      kind: 'personal_sign',
      message: 'Sign me',
    });
    // Still pending -> must NOT be persisted yet
    await persistence1.flush();
    expect(await loadTerminalSigningHistory(storage)).toHaveLength(0);

    expect(
      await service1.decideApproval(signedReq.activeApproval!, 'confirm')
    ).toBe(true);

    // 2. Rejected request with eth_sendTransaction display payload
    const rejectedReq = service1.submitRequest({
      callerSurface: 'terminalWebsite',
      origin: ORIGIN,
      scope: 'external',
      accountRef: ACCOUNT,
      chainId: 1,
      signerKind: 'software',
      approvalComponent: 'TerminalReview',
      signingKind: 'eth_sendTransaction',
      payload: {
        chainId: 1,
        to: '0x2222222222222222222222222222222222222222',
        value: '0x0',
        data: '0x',
      },
    });
    displayMap1.set(rejectedReq.requestId, {
      kind: 'eth_sendTransaction',
      tx: {
        from: ACCOUNT,
        to: '0x2222222222222222222222222222222222222222',
        value: '0x0',
        data: '0x',
      },
    });
    expect(
      await service1.decideApproval(rejectedReq.activeApproval!, 'reject')
    ).toBe(true);

    // 3. Cancelled request
    const cancelledReq = service1.submitRequest(
      makePersonalSignInput('Cancel me')
    );
    expect(service1.cancelRequest(cancelledReq.requestId)).toBe(true);

    // 4. Expired request via session boundary
    const expiredReq = service1.submitRequest(
      makePersonalSignInput('Expire me')
    );
    service1.onSessionBoundary({
      locked: true,
      accountRef: '',
      chainId: 0,
    });

    await persistence1.flush();
    persistence1.dispose();

    expect(
      (await loadTerminalSigningHistory(storage)).find(
        (record) => record.view.requestId === rejectedReq.requestId
      )?.view.callerSurface
    ).toBe('terminalWebsite');
    // Simulate MV3 Service Worker restart with a brand new service + display map
    const displayMap2 = new Map<string, TerminalDisplayPayload>();
    const service2 = new TerminalSigningService(liveExecutor);
    const persistence2 = await attachTerminalSigningHistoryPersistence({
      service: service2,
      storage,
      getDisplayPayload: (id) => displayMap2.get(id),
      saveDisplayPayload: (id, payload) => displayMap2.set(id, payload),
    });

    expect(persistence2.hydratedCount).toBe(4);
    const restored = service2.listRequests();
    expect(restored).toHaveLength(4);
    expect(service2.getRequest(signedReq.requestId)?.status).toBe('signed');
    expect(service2.getRequest(rejectedReq.requestId)?.status).toBe('rejected');
    expect(service2.getRequest(cancelledReq.requestId)?.status).toBe(
      'cancelled'
    );
    expect(service2.getRequest(expiredReq.requestId)?.status).toBe('expired');
    expect(service2.getRequest(expiredReq.requestId)?.outcomeReason).toBe(
      'sessionChanged'
    );

    // Display payloads restored for rich card rendering after restart
    expect(displayMap2.get(signedReq.requestId)).toEqual({
      kind: 'personal_sign',
      message: 'Sign me',
    });
    expect(displayMap2.get(rejectedReq.requestId)).toEqual({
      kind: 'eth_sendTransaction',
      tx: {
        from: ACCOUNT,
        to: '0x2222222222222222222222222222222222222222',
        value: '0x0',
        data: '0x',
      },
    });

    // Hydrated history is strictly read-only and never blocks new requests
    service2.onSessionBoundary({
      locked: false,
      accountRef: ACCOUNT,
      chainId: 1,
    });
    expect(service2.cancelRequest(signedReq.requestId)).toBe(false);
    expect(
      service2.reviseRequest(signedReq.requestId, {
        summary: { title: 'Tampered' },
      })
    ).toBeUndefined();
    const fresh = service2.submitRequest(makePersonalSignInput('Fresh'));
    expect(fresh.status).toBe('awaitingApproval');
    expect(fresh.activeApproval).toBeDefined();

    persistence2.dispose();
  });

  it('never persists synthetic fixtures', async () => {
    const storage = createMemoryStorage();
    const service = new TerminalSigningService();
    const persistence = await attachTerminalSigningHistoryPersistence({
      service,
      storage,
      getDisplayPayload: () => undefined,
      saveDisplayPayload: () => undefined,
    });

    const fx = service.submitFixture('personal-message', {
      approvalComponent: 'TerminalReview',
    });
    expect(await service.decideApproval(fx.activeApproval!, 'reject')).toBe(
      true
    );
    await persistence.flush();

    expect(await loadTerminalSigningHistory(storage)).toHaveLength(0);
    persistence.dispose();
  });

  it('rejects non-terminal, activeApproval-bearing, or corrupt records in storage without wiping valid ones', async () => {
    const validView = {
      origin: ORIGIN,
      scope: 'external',
      operation: 'personal_sign',
      accountRef: ACCOUNT,
      chainId: 1,
      signerKind: 'software',
      summary: { title: 'Sign message', description: 'Valid history' },
      signingKind: 'personal_sign',
      policyVersion: 1,
      allowlistMatch: 'not_applicable',
      requestId: 'req-valid',
      stepId: 'step-1',
      status: 'signed',
      revision: 1,
      riskLevel: 'low',
      policyDecision: 'review',
      policyReasons: [],
      aiReview: { status: 'placeholder', redacted: true },
      createdAt: 1_000,
      updatedAt: 2_000,
      settledAt: 2_000,
    };

    const storage = createMemoryStorage({
      [TERMINAL_SIGNING_HISTORY_STORAGE_KEY]: [
        { view: validView },
        // Malicious pending status attempt
        {
          view: {
            ...validView,
            requestId: 'req-pending',
            status: 'awaitingApproval',
          },
        },
        // Malicious activeApproval injection
        {
          view: {
            ...validView,
            requestId: 'req-with-approval',
            activeApproval: {
              requestId: 'req-with-approval',
              stepId: 'step-1',
              approvalId: 'app-1',
              approvalComponent: 'TerminalReview',
              revision: 1,
              ownerGeneration: 1,
            },
          },
        },
        // Missing settledAt
        {
          view: {
            ...validView,
            requestId: 'req-no-settled',
            settledAt: undefined,
          },
        },
        // Garbage entry
        { bogus: true },
      ],
    });

    const loaded = await loadTerminalSigningHistory(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].view.requestId).toBe('req-valid');
    expect(loaded[0].view.callerSurface).toBe('browserDapp');

    const service = new TerminalSigningService();
    const persistence = await attachTerminalSigningHistoryPersistence({
      service,
      storage,
      getDisplayPayload: () => undefined,
      saveDisplayPayload: () => undefined,
    });
    expect(persistence.hydratedCount).toBe(1);
    expect(service.listRequests().map((r) => r.requestId)).toEqual([
      'req-valid',
    ]);
    persistence.dispose();
  });

  it('caps stored history at MAX_TERMINAL_SIGNING_HISTORY and drops oversized display payloads safely', async () => {
    const storage = createMemoryStorage();
    const displayMap = new Map<string, TerminalDisplayPayload>();
    const service = new TerminalSigningService({
      execute: async () => 'signed',
    });
    service.onSessionBoundary({
      locked: false,
      accountRef: ACCOUNT,
      chainId: 1,
    });
    const persistence = await attachTerminalSigningHistoryPersistence({
      service,
      storage,
      getDisplayPayload: (id) => displayMap.get(id),
      saveDisplayPayload: (id, payload) => displayMap.set(id, payload),
    });

    // Oversized display payload -> view persists, payload omitted
    const hugeReq = service.submitRequest(makePersonalSignInput('Huge'));
    displayMap.set(hugeReq.requestId, {
      kind: 'personal_sign',
      message: 'x'.repeat(MAX_PERSISTED_DISPLAY_PAYLOAD_CHARS + 100),
    });
    await service.decideApproval(hugeReq.activeApproval!, 'confirm');

    // Fill beyond cap
    for (let i = 0; i < MAX_TERMINAL_SIGNING_HISTORY + 10; i++) {
      const req = service.submitRequest(makePersonalSignInput(`msg-${i}`));
      service.cancelRequest(req.requestId);
    }

    await persistence.flush();
    const stored = await loadTerminalSigningHistory(storage);
    expect(stored).toHaveLength(MAX_TERMINAL_SIGNING_HISTORY);

    // Also verify oversized payload specifically when within cap
    const storage2 = createMemoryStorage();
    const displayMap2 = new Map<string, TerminalDisplayPayload>();
    const service2 = new TerminalSigningService({
      execute: async () => 'signed',
    });
    service2.onSessionBoundary({
      locked: false,
      accountRef: ACCOUNT,
      chainId: 1,
    });
    const persistence2 = await attachTerminalSigningHistoryPersistence({
      service: service2,
      storage: storage2,
      getDisplayPayload: (id) => displayMap2.get(id),
      saveDisplayPayload: (id, payload) => displayMap2.set(id, payload),
    });
    const oversized = service2.submitRequest(makePersonalSignInput('Big'));
    displayMap2.set(oversized.requestId, {
      kind: 'personal_sign',
      message: 'y'.repeat(MAX_PERSISTED_DISPLAY_PAYLOAD_CHARS + 50),
    });
    await service2.decideApproval(oversized.activeApproval!, 'confirm');
    await persistence2.flush();

    const stored2 = await loadTerminalSigningHistory(storage2);
    expect(stored2).toHaveLength(1);
    expect(stored2[0].view.requestId).toBe(oversized.requestId);
    expect(stored2[0].displayPayload).toBeUndefined();

    persistence.dispose();
    persistence2.dispose();
  });
});
