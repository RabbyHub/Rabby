import { schedulerFor } from '@/background/service/terminalSigning/scheduler';
import {
  buildFixtureInput,
  cloneTerminalAllowlist,
  DEFAULT_TERMINAL_ALLOWLIST,
  evaluateSigningPolicy,
  SIGNING_REGISTRY,
  TERMINAL_SIGNING_FIXTURES,
  TERMINAL_FIXTURE_ALLOWLIST,
  TerminalSigningService,
} from '@/background/service/terminalSigning';
import type {
  TerminalAllowlistConfig,
  TerminalApprovalRef,
  TerminalSigningInput,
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

function setup(
  context: Partial<
    Pick<TerminalSigningInput, 'scope' | 'origin' | 'approvalComponent'>
  > = {}
) {
  const execute = jest.fn(async () => 'signed' as const);
  const service = new TerminalSigningService({ execute });
  const request = service.submitRequest({ ...input, ...context });
  return { service, execute, request, ref: request.activeApproval! };
}

describe('terminal signing development harness', () => {
  const originalEnv = process.env;
  let service: TerminalSigningService;

  beforeEach(() => {
    process.env = { ...originalEnv, BUILD_ENV: 'DEV' };
    service = new TerminalSigningService();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it.each(['PRO', 'unknown', ''])(
    'blocks every helper in "%s" even with DEBUG',
    (env) => {
      process.env.BUILD_ENV = env;
      process.env.DEBUG = 'true';
      const original = service.submitFixture('personal-message');
      for (const call of [
        () => service.listTerminalSigningFixtures(),
        () => service.submitTerminalSigningFixture('matched-transaction'),
        () => service.simulateTerminalSigningHandoff('personal-message'),
        () => service.simulateTerminalSigningSessionBoundary('lock'),
        () => service.bumpTerminalSigningPolicyVersion(),
        () => service.resetTerminalSigningHarness(),
      ]) {
        expect(call).toThrow('harness disabled');
      }
      expect(service.listRequests()).toEqual([original]);
    }
  );

  it('refuses a custom executor and unsupported approval components', () => {
    const { service: custom, execute } = setup();
    expect(() =>
      custom.submitTerminalSigningFixture('personal-message')
    ).toThrow('harness disabled');
    expect(execute).not.toHaveBeenCalled();
    expect(() =>
      service.submitTerminalSigningFixture(
        'personal-message',
        'Inline' as never
      )
    ).toThrow();
    expect(service.listRequests()).toEqual([]);
  });

  it('lists detached metadata and evaluates dry runs with the fixture policy', () => {
    const fixtures = service.listTerminalSigningFixtures();
    expect(fixtures).toEqual(
      TERMINAL_SIGNING_FIXTURES.map(({ input: _, ...metadata }) => metadata)
    );
    for (const fixture of fixtures) {
      const request = service.submitTerminalSigningFixture(fixture.id);
      expect(request).toMatchObject({
        policyDecision: fixture.expectedDecision,
        riskLevel: fixture.expectedRiskLevel,
      });
      if (request.status === 'awaitingApproval') {
        expect(request.activeApproval?.approvalComponent).toBe(
          'TerminalReview'
        );
        service.cancelRequest(request.requestId);
      } else {
        expect(request.settledAt).toBeDefined();
      }
    }
  });

  it('claims a simulated popup once and never fabricates a signature', async () => {
    const { requestId, handoffId } = service.simulateTerminalSigningHandoff(
      'matched-transaction'
    );
    expect(service.getRequest(requestId)).toMatchObject({
      status: 'transferring',
      activeApproval: undefined,
    });
    const claimed = service.claimHandoff(handoffId)!;
    expect(claimed.activeApproval).toMatchObject({
      requestId,
      approvalComponent: 'TerminalReview',
      ownerGeneration: 2,
    });
    expect(service.claimHandoff(handoffId)).toBeUndefined();
    expect(
      await service.decideApproval(claimed.activeApproval!, 'confirm')
    ).toBe(true);
    expect(service.getRequest(requestId)).toMatchObject({
      status: 'unavailable',
      outcomeReason: 'dryRun',
      activeApproval: undefined,
    });
  });

  it('never strands a queued popup or grants a blocked fixture a token', () => {
    expect(() =>
      service.simulateTerminalSigningHandoff('blocked-target')
    ).toThrow();
    expect(service.listRequests()[0].status).toBe('blocked');
    service.submitTerminalSigningFixture('personal-message');
    expect(() =>
      service.simulateTerminalSigningHandoff('personal-message')
    ).toThrow();
    expect(service.listRequests()).toHaveLength(2);
  });

  it('bumps the current policy, revokes stale consent and resets synthetic state', async () => {
    const token = service.simulateTerminalSigningHandoff('personal-message');
    const version = DEFAULT_TERMINAL_ALLOWLIST.policyVersion;
    expect(service.bumpTerminalSigningPolicyVersion()).toBe(version + 1);
    expect(service.claimHandoff(token.handoffId)).toBeUndefined();
    const ref = service.getRequest(token.requestId)!.activeApproval!;
    expect(service.bumpTerminalSigningPolicyVersion()).toBe(version + 2);
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    expect(service.getRequest(token.requestId)).toMatchObject({
      policyVersion: version + 2,
      revision: 3,
    });
    service.simulateTerminalSigningSessionBoundary('lock');
    service.resetTerminalSigningHarness();
    expect(service.listRequests()).toEqual([]);
    expect(
      service.submitTerminalSigningFixture('personal-message')
    ).toMatchObject({
      policyVersion: version,
      status: 'awaitingApproval',
    });
  });

  it.each(['lock', 'unlock', 'switchAccount', 'switchChain'] as const)(
    'expires the whole simulated queue on %s and requires fresh consent',
    async (kind) => {
      const head = service.submitTerminalSigningFixture('personal-message');
      service.submitTerminalSigningFixture('matched-transaction');
      const next = service.simulateTerminalSigningSessionBoundary(kind);
      expect(service.listRequests().map((r) => r.status)).toEqual([
        'expired',
        'expired',
      ]);
      expect(
        await service.decideApproval(head.activeApproval!, 'confirm')
      ).toBe(false);
      expect(next).toEqual({
        locked: kind === 'lock',
        accountRef: kind === 'switchAccount' ? 'account-2' : 'account-1',
        chainId: kind === 'switchChain' ? 10 : 1,
      });
      if (next.locked) {
        expect(
          service.submitTerminalSigningFixture('personal-message').status
        ).toBe('expired');
        service.simulateTerminalSigningSessionBoundary('unlock');
      }
      const token = service.simulateTerminalSigningHandoff('personal-message');
      expect(service.getRequest(token.requestId)).toMatchObject({
        accountRef: next.accountRef,
        chainId: next.chainId,
      });
      service.simulateTerminalSigningSessionBoundary(kind);
      expect(service.claimHandoff(token.handoffId)).toBeUndefined();
    }
  );
});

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
    const { service, ref, execute } = setup({
      scope: 'internal',
      origin: 'rabby://terminal/trade',
    });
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
  ] as const)(
    'invalidates all pending states on %s',
    async (_, nextSession) => {
      const { service, ref, execute } = setup();
      service.submitRequest(input);
      service.onSessionBoundary(nextSession);
      expect(service.listRequests().map((r) => r.status)).toEqual([
        'expired',
        'expired',
      ]);
      expect(await service.decideApproval(ref, 'confirm')).toBe(false);
      expect(execute).not.toHaveBeenCalled();

      const transfer = setup();
      const token = transfer.service.beginHandoff(
        transfer.ref.requestId,
        transfer.ref
      )!;
      transfer.service.onSessionBoundary(nextSession);
      expect(transfer.service.claimHandoff(token.handoffId)).toBeUndefined();
      expect(transfer.service.failHandoff(token.requestId)).toBe(false);
      expect(transfer.service.getRequest(token.requestId)?.status).toBe(
        'expired'
      );

      const signing = setup({ approvalComponent: 'TerminalReview' });
      const pending = signing.service.decideApproval(signing.ref, 'confirm');
      signing.service.onSessionBoundary(nextSession);
      expect(signing.service.getRequest(signing.ref.requestId)?.status).toBe(
        'sealed'
      );
      expect(await pending).toBe(false);
      expect(signing.service.getRequest(signing.ref.requestId)?.status).toBe(
        'sealed'
      );
    }
  );

  it('requires a matching unlocked session after a boundary', () => {
    const service = new TerminalSigningService();
    service.onSessionBoundary({ ...session, locked: true });
    expect(service.submitRequest(input).status).toBe('expired');
    service.onSessionBoundary(session);
    expect(service.submitRequest({ ...input, chainId: 10 }).status).toBe(
      'expired'
    );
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
    expect(
      await service.decideApproval(claimed.activeApproval!, 'confirm')
    ).toBe(true);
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
      expect(
        service.getRequest(ref.requestId)?.activeApproval?.approvalId
      ).not.toBe(fresh.approvalId);
      expect(service.getRequest(ref.requestId)?.status).toBe(
        'awaitingApproval'
      );
    } finally {
      clock.mockRestore();
    }
  });

  it('revises policy and revokes stale approvals and transfers', async () => {
    const { service, ref } = setup();
    const revised = service.reviseRequest(ref.requestId, {
      operation: 'approveAgent',
    })!;
    expect(revised).toMatchObject({
      revision: 2,
      riskLevel: 'high',
      policyDecision: 'review',
    });
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    const token = service.beginHandoff(ref.requestId, revised.activeApproval!)!;
    const denied = service.reviseRequest(ref.requestId, {
      operation: 'agentSelfSigning',
    })!;
    expect(denied.status).toBe('unavailable');
    expect(denied.activeApproval).toBeUndefined();
    expect(service.claimHandoff(token.handoffId)).toBeUndefined();
  });

  it.each(['software', 'hardware'] as const)(
    'grades agent grants for %s',
    (signerKind) => {
      for (const scope of ['internal', 'external'] as const) {
        const service = new TerminalSigningService();
        const origin =
          scope === 'internal' ? 'rabby://terminal/perps' : input.origin;
        expect(
          service.submitRequest({
            ...input,
            origin,
            scope,
            signerKind,
            operation: 'approveAgent',
          })
        ).toMatchObject({ riskLevel: 'high', policyDecision: 'review' });
        const agent = service.submitRequest({
          ...input,
          scope,
          signerKind,
          agentSelfSigning: true,
        });
        expect(agent).toMatchObject({
          status: 'unavailable',
          policyDecision: 'unavailable',
        });
        expect(agent.activeApproval).toBeUndefined();
      }
    }
  );

  it('recognizes agent grants inside generic signing operations', () => {
    const service = new TerminalSigningService();
    const grant = service.submitRequest({ ...input, action: 'approveAgent' });
    expect(grant).toMatchObject({
      riskLevel: 'high',
      policyDecision: 'review',
    });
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
    expect(service.listRequests().every((r) => r.status === 'cancelled')).toBe(
      true
    );
  });

  it('validates inputs and detaches nested snapshots', () => {
    const { service, ref } = setup();
    expect(() => service.submitRequest({ ...input, origin: ' ' })).toThrow();
    expect(() =>
      service.reviseRequest(ref.requestId, { chainId: 0 })
    ).toThrow();
    const view = service.listRequests()[0];
    Object.assign(view.summary, { title: 'changed' });
    Object.assign(view.activeApproval!, { revision: 20 });
    expect(service.getRequest(ref.requestId)).toMatchObject({
      summary: input.summary,
      activeApproval: ref,
    });
  });

  it('never fabricates a signature on a dry run or an adapter failure', async () => {
    const service = new TerminalSigningService();
    const ref = service.submitRequest({
      ...input,
      approvalComponent: 'TerminalReview',
    }).activeApproval!;
    await service.decideApproval(ref, 'confirm');
    expect(service.getRequest(ref.requestId)).toMatchObject({
      status: 'unavailable',
      outcomeReason: 'dryRun',
    });
    const failed = setup({ approvalComponent: 'TerminalReview' });
    failed.execute.mockRejectedValueOnce(new Error('adapter'));
    await failed.service.decideApproval(failed.ref, 'confirm');
    expect(failed.service.getRequest(failed.ref.requestId)?.status).toBe(
      'uncertain'
    );
  });
});

describe('Guard Mode', () => {
  const origin = 'https://app.aave.com';
  const website = {
    origin,
    callerSurface: 'terminalWebsite',
    scope: 'external',
  } as const;
  const site = {
    label: 'Aave',
    allowedKinds: [
      'eth_sendTransaction',
      'erc20_approve',
      'eth_signTypedData_v4',
    ] as const,
    allowFastSign: false,
  };
  const hyperSite = {
    label: 'Hyperliquid',
    allowedKinds: ['eth_signTypedData_v4', 'eth_sendTransaction'] as const,
    allowFastSign: false,
  };
  const guardedConfig = (): TerminalAllowlistConfig => ({
    ...cloneTerminalAllowlist(),
    websiteRules: {
      [origin]: { ...site, allowedKinds: [...site.allowedKinds] },
      'https://app.hyperliquid.xyz': {
        ...hyperSite,
        allowedKinds: [...hyperSite.allowedKinds],
      },
    },
  });
  const guarded = buildFixtureInput('matched-approval', website);
  const evaluate = (input: TerminalSigningInput, config = guardedConfig()) =>
    evaluateSigningPolicy(input, config);

  it('ships empty default websiteRules with no synthetic targets or active site blocks', () => {
    expect(DEFAULT_TERMINAL_ALLOWLIST).toMatchObject({
      policyVersion: 6,
      trustedDappOrigins: [],
      contractsByChain: {},
      blockedAddresses: [],
      websiteRules: {},
    });
    expect(
      evaluateSigningPolicy(guarded, DEFAULT_TERMINAL_ALLOWLIST)
    ).toMatchObject({
      decision: 'review',
      allowlistMatch: 'unmatched',
      reasons: ['unmatchedTarget'],
    });
    expect(evaluate(guarded)).toMatchObject({
      decision: 'review',
      riskLevel: 'high',
      reasons: ['websiteGuardPassed'],
      allowlistMatch: 'matched',
    });
    expect(
      evaluate({ ...guarded, origin: 'https://app.aave.com.example' })
    ).toMatchObject({
      decision: 'review',
      allowlistMatch: 'unmatched',
      reasons: ['unmatchedTarget'],
    });
    expect(
      evaluate({ ...guarded, origin: 'https://app.hyperliquid.xyz' })
    ).toMatchObject({
      decision: 'deny',
      riskLevel: 'critical',
      reasons: ['websiteKindForbidden'],
      allowlistMatch: 'blocked',
    });
  });

  it('checks network, then spender and signing kind, before scoped eligibility', () => {
    const config = cloneTerminalAllowlist();
    config.websiteRules[origin] = {
      ...site,
      allowedChainIds: [1],
      contractsByChain: TERMINAL_FIXTURE_ALLOWLIST.contractsByChain,
      allowFastSign: true,
    };
    expect(evaluate(guarded, config)).toMatchObject({
      decision: 'eligible',
      riskLevel: 'low',
      reasons: ['websiteAllowlisted'],
    });
    expect(
      evaluate(
        buildFixtureInput('matched-approval', { ...website, chainId: 10 }),
        config
      )
    ).toMatchObject({
      decision: 'deny',
      riskLevel: 'critical',
      allowlistMatch: 'blocked',
      reasons: ['websiteChainForbidden'],
    });
    for (const input of [
      buildFixtureInput('unknown-spender', website),
      buildFixtureInput('matched-approval', {
        ...website,
        payload: { spender: '0x' + 'b'.repeat(40) },
      }),
      buildFixtureInput('typed-data', {
        ...website,
        payload: { verifyingContract: undefined },
      }),
    ])
      expect(evaluate(input, config)).toMatchObject({
        decision: 'deny',
        riskLevel: 'critical',
        allowlistMatch: 'blocked',
        reasons: ['websiteContractForbidden'],
      });
    expect(
      evaluate(buildFixtureInput('unlimited-approval', website), config)
        .decision
    ).toBe('review');
  });

  it.each(['https://app.hyperliquid.xyz', origin])(
    'keeps browser requests manual on %s',
    (siteOrigin) => {
      const config = cloneTerminalAllowlist();
      config.websiteRules[siteOrigin] = { ...site, allowFastSign: true };
      for (const callerSurface of [undefined, 'browserDapp'] as const) {
        const input = buildFixtureInput('matched-transaction', {
          origin: siteOrigin,
          callerSurface,
        });
        expect(evaluate(input, TERMINAL_FIXTURE_ALLOWLIST).decision).toBe(
          'review'
        );
        expect(evaluate(input, config)).toMatchObject({
          decision: 'review',
          allowlistMatch: 'unmatched',
        });
        expect(
          evaluate(
            buildFixtureInput('personal-message', {
              origin: siteOrigin,
              callerSurface,
            }),
            config
          ).decision
        ).toBe('review');
        expect(
          new TerminalSigningService(undefined, config).submitRequest(input)
            .callerSurface
        ).toBe('browserDapp');
      }
    }
  );

  it('keeps grants and delegation high risk and gives blocks precedence', () => {
    const config = cloneTerminalAllowlist();
    config.websiteRules[origin] = {
      ...site,
      allowFastSign: true,
      allowedKinds: ['eth_signTypedData_v4', 'eip7702_authorization'],
    };
    for (const grant of [
      buildFixtureInput('approve-agent', website),
      { ...buildFixtureInput('typed-data', website), action: 'approveAgent' },
    ]) {
      expect(evaluate(grant, config)).toMatchObject({
        decision: 'review',
        riskLevel: 'high',
        reasons: ['agentGrant'],
      });
    }
    expect(
      evaluate(buildFixtureInput('delegation', website), config)
    ).toMatchObject({
      decision: 'review',
      riskLevel: 'high',
      reasons: ['delegationRisk'],
      allowlistMatch: 'matched',
    });
    config.blockedAddresses = ['0x' + 'a'.repeat(40)];
    for (const id of ['approve-agent', 'matched-approval', 'delegation'])
      expect(evaluate(buildFixtureInput(id, website), config)).toMatchObject({
        decision: 'deny',
        riskLevel: 'critical',
        reasons: ['blockedTarget'],
        allowlistMatch: 'blocked',
      });
  });

  it('keeps the synthetic blocklist isolated and binds the caller surface on submission', () => {
    const service = new TerminalSigningService();
    const request = service.submitRequest(buildFixtureInput('blocked-target'));
    expect(request).toMatchObject({
      callerSurface: 'browserDapp',
      status: 'awaitingApproval',
      allowlistMatch: 'unmatched',
    });
    expect(service.submitFixture('blocked-target').status).toBe('blocked');
    expect(() =>
      service.reviseRequest(request.requestId, {
        callerSurface: 'terminalWebsite',
      } as never)
    ).toThrow();
    expect(service.getRequest(request.requestId)).toEqual(request);
    expect(service.getAllowlist()).toEqual(DEFAULT_TERMINAL_ALLOWLIST);
  });

  it('requires an explicit review even when the website would be eligible', async () => {
    const config = cloneTerminalAllowlist();
    config.websiteRules[origin] = { ...site, allowFastSign: true };
    const service = new TerminalSigningService(undefined, config);
    const view = service.submitFixture('matched-approval', website);
    expect(view).toMatchObject({
      callerSurface: 'terminalWebsite',
      status: 'awaitingApproval',
      policyDecision: 'eligible',
    });
    expect(await service.decideApproval(view.activeApproval!, 'confirm')).toBe(
      false
    );
    const token = service.beginHandoff(view.requestId, view.activeApproval!)!;
    const claimed = service.claimHandoff(token.handoffId)!;
    expect(
      await service.decideApproval(claimed.activeApproval!, 'confirm')
    ).toBe(true);
    expect(service.getRequest(view.requestId)?.outcomeReason).toBe('dryRun');
  });
});

describe('Terminal signing registry and policy', () => {
  const config = TERMINAL_FIXTURE_ALLOWLIST;

  it('covers every kind with unique fixture IDs', () => {
    const kinds = TERMINAL_SIGNING_FIXTURES.map(
      (fixture) => fixture.input.signingKind
    );
    expect(new Set(kinds)).toEqual(new Set(Object.keys(SIGNING_REGISTRY)));
    expect(new Set(TERMINAL_SIGNING_FIXTURES.map(({ id }) => id)).size).toBe(
      kinds.length
    );
  });

  it.each(TERMINAL_SIGNING_FIXTURES)(
    '$id parses strictly and presents the evaluated intent',
    ({ id, expectedDecision, expectedRiskLevel }) => {
      const request = buildFixtureInput(id);
      const spec = SIGNING_REGISTRY[request.signingKind];
      const parsed = spec.schema.parse(request.payload);
      expect(spec.schema.parse(parsed)).toEqual(parsed);
      expect(spec.schema.safeParse({ ...parsed, extra: true }).success).toBe(
        false
      );
      const evaluation = evaluateSigningPolicy(request, config);
      expect(evaluation).toEqual(
        evaluateSigningPolicy(buildFixtureInput(id), config)
      );
      expect(evaluation).toMatchObject({
        decision: expectedDecision,
        riskLevel: expectedRiskLevel,
        policyVersion: config.policyVersion,
      });
      const execute = jest.fn(async () => 'signed' as const);
      const service = new TerminalSigningService({ execute });
      const view = service.submitFixture(id);
      expect(view).toMatchObject({
        signingKind: request.signingKind,
        action: request.signingKind,
        operation: expect.any(String),
        summary: spec.inspect(parsed)!.summary,
        chainId: request.chainId,
        accountRef: request.accountRef,
        origin: request.origin,
        revision: 1,
        policyDecision: expectedDecision,
        riskLevel: expectedRiskLevel,
        policyReasons: evaluation.reasons,
        allowlistMatch: evaluation.allowlistMatch,
        policyVersion: config.policyVersion,
      });
      expect(view).not.toHaveProperty('payload');
      if (expectedDecision === 'deny' || expectedDecision === 'unavailable') {
        expect(view.status).toBe(
          expectedDecision === 'deny' ? 'blocked' : 'unavailable'
        );
        expect(view.activeApproval).toBeUndefined();
      } else {
        expect(view.status).toBe('awaitingApproval');
        expect(view.activeApproval).toBeDefined();
      }
      expect(execute).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['blocked-target', 'blockedTarget', 'blocked'],
    ['external-perps', 'externalScopeForbidden', 'not_applicable'],
    ['untrusted-module', 'untrustedInternalModule', 'not_applicable'],
    ['approve-agent', 'agentGrant', 'not_applicable'],
    ['delegation', 'delegationRisk', 'not_applicable'],
    ['agent-self', 'agentSelf', 'not_applicable'],
    ['matched-transaction', 'allowlistedTarget', 'matched'],
    ['unknown-spender', 'unmatchedTarget', 'unmatched'],
    ['typed-data', 'verifyIntent', 'matched'],
  ])('%s applies %s', (id, reason, allowlistMatch) => {
    expect(evaluateSigningPolicy(buildFixtureInput(id), config)).toMatchObject({
      reasons: [reason],
      allowlistMatch,
    });
  });

  it.each([
    'approve-agent',
    'delegation',
    'matched-transaction',
    'matched-approval',
    'typed-data',
    'perps-withdraw',
  ])('blocks %s ahead of review and eligibility', (id) => {
    const deny = cloneTerminalAllowlist();
    deny.blockedAddresses = ['a', 'b', 'c'].map(
      (digit) => '0x' + digit.repeat(40)
    );
    expect(evaluateSigningPolicy(buildFixtureInput(id), deny)).toMatchObject({
      decision: 'deny',
      riskLevel: 'critical',
      reasons: ['blockedTarget'],
    });
  });

  it.each(['software', 'hardware'] as const)(
    'cannot relax agent review for %s',
    (signerKind) => {
      const allow = cloneTerminalAllowlist(config);
      allow.contractsByChain[1]['0x' + 'a'.repeat(40)].allowedKinds = [
        'approve_agent',
        'eip7702_authorization',
      ];
      for (const context of [
        { scope: 'external', origin: 'https://app.uniswap.org' },
        { scope: 'internal', origin: 'rabby://terminal/deposit' },
      ] as const) {
        for (const id of ['approve-agent', 'delegation']) {
          expect(
            evaluateSigningPolicy(
              buildFixtureInput(id, { signerKind, ...context }),
              allow
            )
          ).toMatchObject({ decision: 'review', riskLevel: 'high' });
        }
      }
    }
  );

  it.each(['approveAgent', 'approve_agent'])(
    'retains mandatory review for an explicit %s action',
    (action) => {
      const origin = 'https://app.hyperliquid.xyz';
      const request = buildFixtureInput('typed-data', {
        origin,
        callerSurface: 'terminalWebsite',
      });
      const allow = cloneTerminalAllowlist();
      allow.websiteRules[origin] = {
        label: 'Hyperliquid',
        allowedKinds: ['eth_signTypedData_v4', 'eth_sendTransaction'],
        allowFastSign: true,
      };
      expect(evaluateSigningPolicy(request, allow).decision).toBe('eligible');
      expect(
        evaluateSigningPolicy({ ...request, action }, allow)
      ).toMatchObject({
        decision: 'review',
        riskLevel: 'high',
        reasons: ['agentGrant'],
      });
    }
  );

  it.each(['perps-order', 'perps-cancel', 'perps-withdraw'])(
    'keeps %s internal even for trusted DApps',
    (id) => {
      const request = buildFixtureInput(id, {
        scope: 'external',
        origin: 'https://app.hyperliquid.xyz',
      });
      expect(evaluateSigningPolicy(request, config)).toMatchObject({
        decision: 'deny',
        reasons: ['externalScopeForbidden'],
      });
    }
  );

  it('matches legacy contracts by chain, kind and spender and keeps browser review', () => {
    const policy = (request: TerminalSigningInput) =>
      evaluateSigningPolicy(request, config);
    expect(
      policy(
        buildFixtureInput('matched-approval', {
          origin: 'https://app.uniswap.org.example',
        })
      )
    ).toMatchObject({ decision: 'review', allowlistMatch: 'matched' });
    expect(
      policy(buildFixtureInput('matched-approval', { chainId: 10 }))
    ).toMatchObject({ decision: 'review', allowlistMatch: 'unmatched' });
    expect(
      policy(
        buildFixtureInput('matched-approval', {
          payload: { spender: '0x' + 'b'.repeat(40) },
        })
      )
    ).toMatchObject({ decision: 'review', allowlistMatch: 'unmatched' });
    expect(
      policy(
        buildFixtureInput('matched-approval', {
          payload: { spender: '0x' + 'D'.repeat(40) },
        })
      )
    ).toMatchObject({ decision: 'deny', allowlistMatch: 'blocked' });
    expect(
      policy(
        buildFixtureInput('unknown-spender', {
          payload: { token: '0x' + 'a'.repeat(40) },
        })
      )
    ).toMatchObject({ decision: 'review', allowlistMatch: 'unmatched' });
    expect(
      policy(
        buildFixtureInput('matched-approval', {
          scope: 'internal',
          origin: 'rabby://terminal/deposit',
        })
      )
    ).toMatchObject({ decision: 'eligible', allowlistMatch: 'matched' });
  });

  it.each(['unlimited', '0x' + 'F'.repeat(64), ((1n << 256n) - 1n).toString()])(
    'never fast-signs unlimited amount %s',
    (amount) => {
      const view = new TerminalSigningService().submitFixture(
        'matched-approval',
        { payload: { amount } }
      );
      expect(view).toMatchObject({
        riskLevel: 'high',
        policyDecision: 'review',
        allowlistMatch: 'matched',
      });
      expect(view.summary.title).toContain('Unlimited');
    }
  );

  it('rejects unknown kinds, malformed or mismatched payloads without execution', () => {
    const execute = jest.fn(async () => 'signed' as const);
    const service = new TerminalSigningService({ execute });
    const unknown = {
      ...buildFixtureInput('matched-transaction'),
      signingKind: 'constructor',
    };
    expect(
      evaluateSigningPolicy({ ...unknown, agentSelfSigning: true }, config)
        .reasons
    ).toEqual(['agentSelf']);
    expect(evaluateSigningPolicy(unknown, config).reasons).toEqual([
      'unknownSigningKind',
    ]);
    expect(
      service.submitRequest(unknown as TerminalSigningInput)
    ).toMatchObject({ status: 'unavailable', activeApproval: undefined });
    for (const payload of [
      { chainId: 2 },
      { to: '0x1234' },
      { value: '-1' },
      { data: '0x1' },
    ]) {
      const invalid = buildFixtureInput('matched-transaction', { payload });
      expect(evaluateSigningPolicy(invalid, config).decision).toBe(
        'unavailable'
      );
      expect(() => service.submitRequest(invalid)).toThrow();
    }
    expect(() =>
      service.submitFixture('perps-order', {
        origin: ' rabby://terminal/perps',
      })
    ).toThrow();
    expect(service.listRequests()).toHaveLength(1);
    expect(execute).not.toHaveBeenCalled();
  });

  it('derives summaries from detached payloads and revises targets under fresh policy', async () => {
    const service = new TerminalSigningService();
    const request = buildFixtureInput('matched-transaction');
    const view = service.submitRequest({
      ...request,
      summary: { title: 'spoof' },
    });
    expect(view.summary.description).toContain(
      '1000 wei to 0x' + 'a'.repeat(40)
    );
    Object.assign(request.payload, { value: '5' });
    service.updateAllowlist(config);
    const renewed = service.getRequest(view.requestId)!;
    expect(renewed.summary).toEqual(view.summary);
    const changed = service.reviseRequest(view.requestId, {
      payload: buildFixtureInput('blocked-target').payload,
    });
    expect(changed?.status).toBe('blocked');
    expect(
      await service.decideApproval(renewed.activeApproval!, 'confirm')
    ).toBe(false);
  });
});

describe('Terminal signing queue under policy and session changes', () => {
  it.each([false, true])(
    'revokes previous approvals and handoffs (transferring=%s)',
    async (transfer) => {
      const execute = jest.fn(async () => 'signed' as const);
      const service = new TerminalSigningService({ execute });
      const head = service.submitFixture('matched-transaction');
      const queued = service.submitFixture('matched-approval');
      const ref = head.activeApproval!;
      const token = transfer
        ? service.beginHandoff(head.requestId, ref)!
        : undefined;
      const next = cloneTerminalAllowlist(TERMINAL_FIXTURE_ALLOWLIST);
      const router = next.contractsByChain[1]['0x' + 'a'.repeat(40)];
      router.allowedKinds = ['personal_sign'];
      service.updateAllowlist(next);
      router.allowedKinds = ['eth_sendTransaction', 'erc20_approve'];
      expect(await service.decideApproval(ref, 'confirm')).toBe(false);
      expect(await service.decideApproval(ref, 'reject')).toBe(false);
      if (token) {
        expect(service.claimHandoff(token.handoffId)).toBeUndefined();
        expect(service.failHandoff(token.requestId)).toBe(false);
      }
      const fresh = service.getRequest(head.requestId)!;
      expect(fresh).toMatchObject({
        revision: 2,
        allowlistMatch: 'unmatched',
        policyVersion: head.policyVersion + 1,
        policyDecision: 'review',
        status: 'awaitingApproval',
      });
      expect(fresh.activeApproval!.approvalId).not.toBe(ref.approvalId);
      expect(service.getRequest(queued.requestId)).toMatchObject({
        revision: 2,
        policyVersion: fresh.policyVersion,
        policyDecision: 'review',
        status: 'queued',
      });
      expect(service.submitFixture('matched-transaction').allowlistMatch).toBe(
        'unmatched'
      );
      expect(
        await service.decideApproval(fresh.activeApproval!, 'reject')
      ).toBe(true);
      expect(
        service.getRequest(queued.requestId)?.activeApproval?.revision
      ).toBe(2);
      expect(execute).not.toHaveBeenCalled();
    }
  );

  it('skips newly blocked requests without resurrecting settled work', () => {
    const service = new TerminalSigningService();
    service.submitFixture('blocked-target');
    service.submitFixture('matched-transaction');
    service.submitFixture('matched-approval');
    service.submitFixture('personal-message');
    service.updateAllowlist({
      ...cloneTerminalAllowlist(),
      policyVersion: 10,
      blockedAddresses: ['0x' + 'a'.repeat(40)],
    });
    expect(
      service
        .listRequests()
        .map(({ status, policyVersion }) => [status, policyVersion])
    ).toEqual([
      ['blocked', DEFAULT_TERMINAL_ALLOWLIST.policyVersion],
      ['blocked', 10],
      ['blocked', 10],
      ['awaitingApproval', 10],
    ]);
    expect(
      service.listRequests().filter((item) => item.activeApproval)
    ).toHaveLength(1);
  });

  it('retains the execution slot and refreshes only pending requests', async () => {
    const { service, execute, ref } = setup({
      scope: 'internal',
      origin: 'rabby://terminal/trade',
    });
    const pending = service.decideApproval(ref, 'confirm');
    const next = service.submitFixture('matched-transaction');
    service.updateAllowlist(cloneTerminalAllowlist());
    expect(service.getRequest(next.requestId)).toMatchObject({
      status: 'queued',
      revision: 2,
    });
    expect(await pending).toBe(true);
    expect(service.getRequest(next.requestId)?.activeApproval?.revision).toBe(
      2
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('cannot restore a popup if its session becomes invalid during transfer', () => {
    const { service, ref } = setup();
    const token = service.beginHandoff(ref.requestId, ref)!;
    // Simulate invalidation before boundary cleanup to exercise the local guard.
    service['session'] = { ...session, locked: true };
    expect(service.failHandoff(token.requestId)).toBe(false);
    expect(service.claimHandoff(token.handoffId)).toBeUndefined();
    expect(service.getRequest(ref.requestId)).toMatchObject({
      status: 'expired',
      activeApproval: undefined,
    });
  });

  it('expires stale queue entries before promoting the next valid owner', async () => {
    const { service, ref } = setup();
    const stale = service.submitFixture('personal-message', { chainId: 10 });
    const valid = service.submitFixture('personal-message');
    service['session'] = session;
    expect(await service.decideApproval(ref, 'reject')).toBe(true);
    expect(service.getRequest(stale.requestId)).toMatchObject({
      status: 'expired',
      activeApproval: undefined,
    });
    expect(service.getRequest(valid.requestId)?.status).toBe(
      'awaitingApproval'
    );
  });

  it('resets fixture state and ignores a late execution', async () => {
    const { service, ref } = setup({ approvalComponent: 'TerminalReview' });
    const pending = service.decideApproval(ref, 'confirm');
    service.updateAllowlist({
      ...cloneTerminalAllowlist(),
      trustedDappOrigins: [],
    });
    service.resetForTesting();
    expect(service.listRequests()).toEqual([]);
    const fresh = service.submitFixture('matched-transaction');
    expect(fresh).toMatchObject({
      policyDecision: 'review',
      allowlistMatch: 'matched',
    });
    expect(await pending).toBe(false);
    expect(service.listRequests()).toEqual([fresh]);
  });
});

it('keeps a review selectable during a batch and requires a fresh click after release', async () => {
  const { service, ref, execute } = setup({
    approvalComponent: 'TerminalReview',
  });
  const scheduler = schedulerFor(service);
  const batch = scheduler.reserve(2);
  const release = scheduler.enter(batch, 0);
  release();
  expect(await service.decideWithStatus(ref, 'confirm')).toEqual({
    accepted: false,
    busy: true,
  });
  expect(service.getRequest(ref.requestId)?.activeApproval).toEqual(ref);
  expect(execute).not.toHaveBeenCalled();
  scheduler.release(batch);
  expect(execute).not.toHaveBeenCalled();
  expect(await service.decideWithStatus(ref, 'confirm')).toEqual({
    accepted: true,
    busy: false,
  });
  expect(execute).toHaveBeenCalledTimes(1);
});

it('drains a sealed executor before accepting another confirmation and permits rejection', async () => {
  const { service, ref, execute } = setup({
    approvalComponent: 'TerminalReview',
  });
  let finish!: () => void;
  execute.mockImplementationOnce(
    () =>
      new Promise<'signed'>((resolve) => {
        finish = () => resolve('signed');
      })
  );
  const first = service.decideApproval(ref, 'confirm');
  service.onSessionBoundary(session);
  const next = service.submitRequest({
    ...input,
    approvalComponent: 'TerminalReview',
  }).activeApproval!;
  expect(await service.decideWithStatus(next, 'confirm')).toEqual({
    accepted: false,
    busy: true,
  });
  expect(await service.decideApproval(next, 'reject')).toBe(true);
  finish();
  expect(await first).toBe(false);
  expect(service.getRequest(ref.requestId)?.status).toBe('sealed');
  expect(schedulerFor(service).busy).toBe(false);
});
