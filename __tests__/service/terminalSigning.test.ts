import {
  TerminalSigningService,
  type TerminalApprovalRef,
  type TerminalSigningInput,
} from '@/background/service/terminalSigning';

const input: TerminalSigningInput = {
  origin: 'https://app.example',
  scope: 'external',
  operation: 'signTypedData',
  accountRef: 'account-1',
  chainId: 1,
  signerKind: 'software',
  summary: { title: 'Sign a message' },
};
const session = { locked: false, accountRef: input.accountRef, chainId: 1 };

function setup() {
  const execute = jest.fn(async () => 'signed' as const);
  const service = new TerminalSigningService({ execute });
  const request = service.submitRequest(input);
  return { service, execute, request, ref: request.activeApproval! };
}

describe('TerminalSigningService', () => {
  it.each([
    'approvalId',
    'approvalComponent',
    'ownerGeneration',
    'revision',
    'stepId',
    'requestId',
  ] as const)('requires an exact %s', async (field) => {
    const { service, ref, execute } = setup();
    const missing = { ...ref };
    Reflect.deleteProperty(missing, field);
    const value = ref[field];
    const wrong = {
      ...ref,
      [field]: typeof value === 'number' ? value + 1 : 'TerminalReview',
    };
    for (const invalid of [missing, wrong]) {
      expect(await service.decideApproval(invalid, 'confirm')).toBe(false);
      expect(await service.decideApproval(invalid, 'reject')).toBe(false);
      expect(service.beginHandoff(ref.requestId, invalid)).toBeUndefined();
    }
    expect(service.getRequest(ref.requestId)?.activeApproval).toEqual(ref);
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects missing consent without touching the queue', async () => {
    const { service, ref, execute } = setup();
    const missing = (undefined as unknown) as TerminalApprovalRef;
    expect(await service.decideApproval(missing, 'confirm')).toBe(false);
    expect(await service.decideApproval(ref, undefined!)).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });

  it('consumes approval before execution and promotes the queue once', async () => {
    const { service, ref, execute } = setup();
    const next = service.submitRequest(input);
    expect(next.status).toBe('queued');
    const first = service.decideApproval(ref, 'confirm');
    expect(service.getRequest(ref.requestId)?.status).toBe('signing');
    expect(service.cancelRequest(ref.requestId)).toBe(false);
    expect(service.reviseRequest(ref.requestId, {})).toBeUndefined();
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    expect(await first).toBe(true);
    expect(await service.decideApproval(ref, 'reject')).toBe(false);
    expect(service.getRequest(ref.requestId)?.status).toBe('signed');
    const nextRef = service.getRequest(next.requestId)!.activeApproval!;
    expect(await service.decideApproval(nextRef, 'reject')).toBe(true);
    expect(service.getRequest(next.requestId)?.status).toBe('rejected');
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['lock', { ...session, locked: true }],
    ['unlock', session],
    ['account', { ...session, accountRef: 'account-2' }],
    ['chain', { ...session, chainId: 10 }],
  ] as const)('invalidates all pending states on %s', async (_, nextSession) => {
    const { service, ref, execute } = setup();
    service.submitRequest(input);
    service.onSessionBoundary(nextSession);
    expect(service.listRequests().map((r) => r.status)).toEqual(['expired', 'expired']);
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    expect(execute).not.toHaveBeenCalled();

    const transfer = setup();
    const token = transfer.service.beginHandoff(transfer.ref.requestId, transfer.ref)!;
    transfer.service.onSessionBoundary(nextSession);
    expect(transfer.service.claimHandoff(token.handoffId)).toBeUndefined();
    expect(transfer.service.failHandoff(token.requestId)).toBe(false);
    expect(transfer.service.getRequest(token.requestId)?.status).toBe('expired');

    const signing = setup();
    const pending = signing.service.decideApproval(signing.ref, 'confirm');
    signing.service.onSessionBoundary(nextSession);
    expect(signing.service.getRequest(signing.ref.requestId)?.status).toBe('sealed');
    expect(await pending).toBe(false);
    expect(signing.service.getRequest(signing.ref.requestId)?.status).toBe('sealed');
  });

  it('requires a matching unlocked session after a boundary', () => {
    const service = new TerminalSigningService();
    service.onSessionBoundary({ ...session, locked: true });
    expect(service.submitRequest(input).status).toBe('expired');
    service.onSessionBoundary(session);
    expect(service.submitRequest({ ...input, chainId: 10 }).status).toBe('expired');
    expect(service.submitRequest(input).status).toBe('awaitingApproval');
  });

  it('hands off once with no overlapping owners or reusable popup refs', async () => {
    const { service, ref, execute } = setup();
    const token = service.beginHandoff(ref.requestId, ref)!;
    expect(service.getRequest(ref.requestId)?.activeApproval).toBeUndefined();
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    expect(service.claimHandoff('wrong')).toBeUndefined();
    const claimed = service.claimHandoff(token.handoffId)!;
    expect(claimed.activeApproval?.approvalComponent).toBe('TerminalReview');
    expect(service.claimHandoff(token.handoffId)).toBeUndefined();
    expect(service.failHandoff(ref.requestId)).toBe(false);
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    expect(await service.decideApproval(claimed.activeApproval!, 'confirm')).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('restores a fresh popup approval on failure or timeout', async () => {
    const { service, ref } = setup();
    const token = service.beginHandoff(ref.requestId, ref)!;
    expect(service.failHandoff(ref.requestId)).toBe(true);
    expect(service.claimHandoff(token.handoffId)).toBeUndefined();
    const fresh = service.getRequest(ref.requestId)!.activeApproval!;
    expect(fresh.approvalComponent).toBe('DappPopup');
    expect(fresh.ownerGeneration).toBeGreaterThan(ref.ownerGeneration);
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    const retry = service.beginHandoff(ref.requestId, fresh)!;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(retry.expiresAt);
    try {
      expect(service.claimHandoff(retry.handoffId)).toBeUndefined();
      expect(service.getRequest(ref.requestId)?.activeApproval?.approvalId)
        .not.toBe(fresh.approvalId);
      expect(service.getRequest(ref.requestId)?.status).toBe('awaitingApproval');
    } finally {
      clock.mockRestore();
    }
  });

  it('revises policy and revokes stale approvals and transfers', async () => {
    const { service, ref } = setup();
    const revised = service.reviseRequest(ref.requestId, { operation: 'approveAgent' })!;
    expect(revised).toMatchObject({ revision: 2, riskLevel: 'high', policyDecision: 'review' });
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    const token = service.beginHandoff(ref.requestId, revised.activeApproval!)!;
    const denied = service.reviseRequest(ref.requestId, { operation: 'agentSelfSigning' })!;
    expect(denied.status).toBe('unavailable');
    expect(denied.activeApproval).toBeUndefined();
    expect(service.claimHandoff(token.handoffId)).toBeUndefined();
  });

  it.each(['software', 'hardware'] as const)('grades agent grants for %s', (signerKind) => {
    for (const scope of ['internal', 'external'] as const) {
      const service = new TerminalSigningService();
      expect(service.submitRequest({ ...input, scope, signerKind, operation: 'approveAgent' }))
        .toMatchObject({ riskLevel: 'high', policyDecision: 'review' });
      const agent = service.submitRequest({ ...input, scope, signerKind, agentSelfSigning: true });
      expect(agent).toMatchObject({ status: 'unavailable', policyDecision: 'unavailable' });
      expect(agent.activeApproval).toBeUndefined();
    }
  });

  it('recognizes agent grants inside generic signing operations', () => {
    const service = new TerminalSigningService();
    const grant = service.submitRequest({ ...input, action: 'approveAgent' });
    expect(grant).toMatchObject({ riskLevel: 'high', policyDecision: 'review' });
    const revised = service.reviseRequest(grant.requestId, {
      summary: { title: 'Updated grant' },
    });
    expect(revised?.riskLevel).toBe('high');
  });

  it('fails closed on a malformed session and recovers on unlock', () => {
    const { service } = setup();
    service.onSessionBoundary(session);
    service.onSessionBoundary({ ...session, accountRef: '' });
    expect(service.submitRequest(input).status).toBe('expired');
    service.onSessionBoundary(session);
    expect(service.submitRequest(input).status).toBe('awaitingApproval');
  });

  it('cancels pending requests and never resurrects settled ones', () => {
    const { service, ref } = setup();
    const queued = service.submitRequest(input);
    const next = service.submitRequest(input);
    expect(service.cancelRequest(queued.requestId)).toBe(true);
    const token = service.beginHandoff(ref.requestId, ref)!;
    expect(service.cancelRequest(ref.requestId)).toBe(true);
    expect(service.claimHandoff(token.handoffId)).toBeUndefined();
    expect(service.cancelRequest(next.requestId)).toBe(true);
    expect(service.reviseRequest(next.requestId, {})).toBeUndefined();
    expect(service.listRequests().every((r) => r.status === 'cancelled')).toBe(true);
  });

  it('validates inputs and detaches nested snapshots', () => {
    const { service, ref } = setup();
    expect(() => service.submitRequest({ ...input, origin: ' ' })).toThrow();
    expect(() => service.reviseRequest(ref.requestId, { chainId: 0 })).toThrow();
    const view = service.listRequests()[0];
    Object.assign(view.summary, { title: 'changed' });
    Object.assign(view.activeApproval!, { revision: 20 });
    expect(service.getRequest(ref.requestId)).toMatchObject({ summary: input.summary, activeApproval: ref });
  });

  it('never fabricates a signature on a dry run or an adapter failure', async () => {
    const service = new TerminalSigningService();
    const ref = service.submitRequest(input).activeApproval!;
    await service.decideApproval(ref, 'confirm');
    expect(service.getRequest(ref.requestId)).toMatchObject({ status: 'unavailable', outcomeReason: 'dryRun' });
    const failed = setup();
    failed.execute.mockRejectedValueOnce(new Error('adapter'));
    await failed.service.decideApproval(failed.ref, 'confirm');
    expect(failed.service.getRequest(failed.ref.requestId)?.status).toBe('uncertain');
  });
});
