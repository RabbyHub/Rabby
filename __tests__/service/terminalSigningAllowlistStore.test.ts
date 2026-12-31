import {
  buildFixtureInput,
  cloneTerminalAllowlist,
  DEFAULT_TERMINAL_ALLOWLIST,
  TERMINAL_FIXTURE_ALLOWLIST,
  evaluateSigningPolicy,
  TerminalSigningService,
} from '@/background/service/terminalSigning';
import {
  addBlockedSpender,
  addContractRule,
  loadTerminalAllowlist,
  prepareTerminalAllowlistUpdate,
  removeBlockedSpender,
  removeContractRule,
  resetTerminalAllowlist,
  saveTerminalAllowlist,
  validateTerminalAllowlistConfig,
} from '@/background/service/terminalSigning/allowlistStore';

const key = 'terminal_signing_allowlist_v1';
const router = '0x' + 'a'.repeat(40);
const spender = '0x' + 'c'.repeat(40);
const mixed = '0x' + 'Cc'.repeat(20);
const rule = {
  label: 'Test spender',
  allowedKinds: ['erc20_approve'],
  allowFastSign: true,
} as const;

function memoryStorage(value?: unknown) {
  const items: Record<string, unknown> = { [key]: value };
  return {
    get: jest.fn(async (name: string) => ({ [name]: items[name] })),
    set: jest.fn(async (data: Record<string, unknown>) => {
      Object.assign(items, data);
    }),
  };
}

describe('terminal allowlist storage', () => {
  it.each([3, 4, 5, 6])(
    'preserves v%s blocks and narrowed modules on startup',
    async (policyVersion) => {
      const service = new TerminalSigningService();
      const stored = await loadTerminalAllowlist(
        memoryStorage({
          ...cloneTerminalAllowlist(),
          policyVersion,
          internalModules: [],
          blockedAddresses: [spender],
        })
      );
      if (stored.policyVersion > service.getAllowlist().policyVersion)
        service.updateAllowlist(stored);
      expect(service.getAllowlist()).toMatchObject({
        internalModules: [],
        blockedAddresses: [spender],
      });
    }
  );
  it('versions a block edit once before persistence and prevents removing a site via the wallet', async () => {
    const storage = memoryStorage();
    const service = new TerminalSigningService();
    const snapshot = service.getAllowlist();
    const next = prepareTerminalAllowlistUpdate(snapshot, {
      ...snapshot,
      blockedAddresses: [spender],
    });
    expect(next.policyVersion).toBe(snapshot.policyVersion + 1);
    expect(prepareTerminalAllowlistUpdate(snapshot, next)).toEqual(next);
    await saveTerminalAllowlist(next, storage);
    service.updateAllowlist(next);
    expect(await loadTerminalAllowlist(storage)).toEqual(
      service.getAllowlist()
    );
    expect(() =>
      prepareTerminalAllowlistUpdate(next, {
        ...next,
        websiteRules: {
          'https://app.hyperliquid.xyz': {
            label: 'Hyperliquid',
            allowedKinds: ['eth_sendTransaction'],
            allowFastSign: false,
          },
        },
      })
    ).toThrow('read-only');
  });

  it('round trips a detached, normalized snapshot under the v1 key', async () => {
    const storage = memoryStorage();
    const config = {
      ...cloneTerminalAllowlist(),
      policyVersion: 7,
      contractsByChain: { 10: { [mixed]: rule } },
      blockedAddresses: [router.toUpperCase()],
    };
    await saveTerminalAllowlist(config, storage);
    const expected = {
      ...config,
      contractsByChain: { 10: { [spender]: rule } },
      blockedAddresses: [router],
    };
    expect(storage.set).toHaveBeenCalledWith({ [key]: expected });
    const loaded = await loadTerminalAllowlist(storage);
    expect(loaded).toEqual(expected);
    loaded.contractsByChain[10][spender].label = 'Edited';
    expect(await loadTerminalAllowlist(storage)).toEqual(expected);
  });

  it('accepts only unchanged website rules and drops stale synthetic storage', async () => {
    const origin = 'https://app.aave.com';
    const base = cloneTerminalAllowlist();
    const injectedSite = {
      label: 'Aave',
      allowedKinds: ['eth_sendTransaction'] as const,
      allowFastSign: false,
    };
    expect(
      validateTerminalAllowlistConfig({
        ...base,
        websiteRules: {},
      }).websiteRules
    ).toEqual({});
    for (const websiteRules of [
      { [origin]: injectedSite },
      { [origin]: { ...injectedSite, allowFastSign: true } },
      { [origin]: { ...injectedSite, allowedKinds: ['personal_sign'] } },
    ])
      expect(() =>
        validateTerminalAllowlistConfig({ ...base, websiteRules })
      ).toThrow();
    const stale = {
      ...TERMINAL_FIXTURE_ALLOWLIST,
      policyVersion: 8,
      websiteRules: undefined,
    };
    expect(await loadTerminalAllowlist(memoryStorage(stale))).toEqual(
      DEFAULT_TERMINAL_ALLOWLIST
    );
  });
  it.each([
    undefined,
    'invalid',
    { ...DEFAULT_TERMINAL_ALLOWLIST, policyVersion: 0 },
    { ...DEFAULT_TERMINAL_ALLOWLIST, blockedAddresses: ['bad'] },
    {
      ...DEFAULT_TERMINAL_ALLOWLIST,
      contractsByChain: { '01': { [spender]: rule } },
    },
    {
      ...DEFAULT_TERMINAL_ALLOWLIST,
      contractsByChain: { 1: { [spender]: rule, [mixed]: rule } },
    },
    { ...DEFAULT_TERMINAL_ALLOWLIST, internalModules: ['rabby://other'] },
    {
      ...DEFAULT_TERMINAL_ALLOWLIST,
      trustedDappOrigins: ['https://other.example'],
    },
  ])(
    'falls back to detached defaults on missing or corrupt data %#',
    async (value) => {
      const storage = memoryStorage(value);
      const config = await loadTerminalAllowlist(storage);
      expect(config).toEqual(DEFAULT_TERMINAL_ALLOWLIST);
      expect(config.websiteRules).not.toBe(
        DEFAULT_TERMINAL_ALLOWLIST.websiteRules
      );
      expect(storage.set).not.toHaveBeenCalled();
    }
  );

  it('falls back on read errors and surfaces write failures', async () => {
    const storage = memoryStorage();
    storage.get.mockRejectedValueOnce(new Error('read failed'));
    expect(await loadTerminalAllowlist(storage)).toEqual(
      DEFAULT_TERMINAL_ALLOWLIST
    );
    storage.set.mockRejectedValueOnce(new Error('write failed'));
    await expect(
      saveTerminalAllowlist(cloneTerminalAllowlist(), storage)
    ).rejects.toThrow('write failed');
  });

  it('rejects unsafe agent grants on mutation, validation and persistence', async () => {
    const config = cloneTerminalAllowlist();
    const unsafe = {
      ...rule,
      allowedKinds: ['erc20_approve', 'approve_agent'],
    } as const;
    expect(() => addContractRule(config, 10, spender, unsafe)).toThrow();
    config.contractsByChain[1] = { [router]: unsafe };
    expect(() => validateTerminalAllowlistConfig(config)).toThrow();
    const storage = memoryStorage(config);
    await expect(saveTerminalAllowlist(config, storage)).rejects.toThrow();
    expect(storage.set).not.toHaveBeenCalled();
    expect(await loadTerminalAllowlist(storage)).toEqual(
      DEFAULT_TERMINAL_ALLOWLIST
    );
  });
});

describe('terminal allowlist edits', () => {
  const base = cloneTerminalAllowlist();

  it('increments once per edit, normalizes both ways and never mutates the input', () => {
    const added = addContractRule(base, 10, mixed, rule);
    const blocked = addBlockedSpender(added, mixed);
    const removed = removeContractRule(blocked, 10, mixed);
    const unblocked = removeBlockedSpender(removed, mixed);
    const reset = resetTerminalAllowlist(removed);
    expect(
      [added, blocked, removed, unblocked].map((item) => item.policyVersion)
    ).toEqual([1, 2, 3, 4].map((n) => base.policyVersion + n));
    expect(added.contractsByChain[10][spender]).toEqual(rule);
    expect(added.blockedAddresses).not.toContain(spender);
    expect(blocked.blockedAddresses).toContain(spender);
    expect(removed.contractsByChain[10]).toBeUndefined();
    expect(unblocked.blockedAddresses).not.toContain(spender);
    expect(reset).toEqual({
      ...DEFAULT_TERMINAL_ALLOWLIST,
      policyVersion: removed.policyVersion + 1,
    });
    expect(base).toEqual(DEFAULT_TERMINAL_ALLOWLIST);
    expect(() => addContractRule(added, 10, spender, rule)).toThrow();
    expect(() => addBlockedSpender(blocked, spender)).toThrow();
    expect(() =>
      resetTerminalAllowlist({
        ...base,
        policyVersion: Number.MAX_SAFE_INTEGER,
      })
    ).toThrow();
  });

  it.each(['0x123', '0x' + 'z'.repeat(40), spender + '0', spender.slice(2)])(
    'rejects malformed address %s',
    (invalid) => {
      expect(() => addContractRule(base, 1, invalid, rule)).toThrow();
      expect(() => removeContractRule(base, 1, invalid)).toThrow();
      expect(() => addBlockedSpender(base, invalid)).toThrow();
      expect(() => removeBlockedSpender(base, invalid)).toThrow();
    }
  );

  it.each([0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1])(
    'rejects chain %s',
    (chain) => {
      expect(() => addContractRule(base, chain, spender, rule)).toThrow();
      expect(() => removeContractRule(base, chain, router)).toThrow();
    }
  );

  it('rejects empty, duplicate, unknown and non-fast signing kinds for fast signing', () => {
    for (const allowedKinds of [
      [],
      ['erc20_approve', 'erc20_approve'],
      ['unknown'],
      ['personal_sign'],
    ]) {
      expect(() =>
        addContractRule(base, 1, spender, {
          ...rule,
          allowedKinds: allowedKinds as never,
        })
      ).toThrow();
    }
  });

  it('matches spender and chain exactly, preserving blocks and mandatory reviews', () => {
    const next = addContractRule(base, 1, mixed, rule);
    const input = buildFixtureInput('unknown-spender');
    expect(evaluateSigningPolicy(input, base).decision).toBe('review');
    expect(evaluateSigningPolicy(input, next)).toMatchObject({
      decision: 'review',
      allowlistMatch: 'matched',
    });
    expect(
      evaluateSigningPolicy(
        buildFixtureInput('unknown-spender', { chainId: 10 }),
        next
      ).decision
    ).toBe('review');
    expect(
      evaluateSigningPolicy(
        buildFixtureInput('unknown-spender', {
          payload: { spender: '0x' + 'e'.repeat(40) },
        }),
        next
      ).decision
    ).toBe('review');
    expect(
      evaluateSigningPolicy(input, addBlockedSpender(next, mixed)).decision
    ).toBe('deny');
    expect(
      evaluateSigningPolicy(buildFixtureInput('unlimited-approval'), next)
        .decision
    ).toBe('review');
    expect(
      evaluateSigningPolicy(buildFixtureInput('approve-agent'), next)
    ).toMatchObject({ decision: 'review', riskLevel: 'high' });
    expect(
      evaluateSigningPolicy(buildFixtureInput('agent-self'), next).decision
    ).toBe('unavailable');
  });

  it('invalidates prior consent and re-evaluates active and queued work on each update', async () => {
    const service = new TerminalSigningService();
    const configured = addContractRule(base, 1, router, rule);
    service.updateAllowlist(configured);
    const head = service.submitRequest(
      buildFixtureInput('matched-transaction')
    );
    const queued = service.submitRequest(buildFixtureInput('matched-approval'));
    const ref = head.activeApproval!;
    const removed = removeContractRule(configured, 1, router);
    service.updateAllowlist(removed);
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    const fresh = service.getRequest(head.requestId)!;
    expect(fresh.activeApproval?.approvalId).not.toBe(ref.approvalId);
    expect(fresh).toMatchObject({
      status: 'awaitingApproval',
      policyVersion: removed.policyVersion,
      policyDecision: 'review',
    });
    expect(service.getRequest(queued.requestId)).toMatchObject({
      status: 'queued',
      policyVersion: removed.policyVersion,
      policyDecision: 'review',
    });
    const token = service.beginHandoff(head.requestId, fresh.activeApproval!)!;
    const blocked = addBlockedSpender(removed, router);
    service.updateAllowlist(blocked);
    expect(service.claimHandoff(token.handoffId)).toBeUndefined();
    for (const request of [head, queued]) {
      expect(service.getRequest(request.requestId)).toMatchObject({
        policyVersion: blocked.policyVersion,
        status: 'blocked',
        policyDecision: 'deny',
      });
    }
  });
});
