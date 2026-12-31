import { EventEmitter } from 'events';
import { EVENTS } from '@/constant/events';
import {
  cloneTerminalAllowlist,
  createHardwareSignerExecutor,
  createSoftwareSignerExecutor,
  TerminalSigningService,
} from '@/background/service/terminalSigning';
import { attachTerminalSigningSessionBridge } from '@/background/service/terminalSigning/sessionBridge';

const fixture = 'personal-message';
const rejection = { code: 'DEVICE_REJECTED', confirmedNotExecuted: true };

// Exercise injected adapter ports with a regular request. The fixture API
// always simulates signing, even on services with a custom executor.
const adapterRequest = {
  origin: 'https://app.example',
  scope: 'external',
  accountRef: 'account-1',
  chainId: 1,
  signerKind: 'hardware',
  signingKind: 'personal_sign',
  payload: { chainId: 1, message: 'Adapter test' },
} as const;

function setup(selectSite = true) {
  let finish!: (receipt: unknown) => void;
  const sign = jest.fn(
    () => new Promise<unknown>((resolve) => (finish = resolve))
  );
  const service = new TerminalSigningService(
    createHardwareSignerExecutor(sign)
  );
  const keyringService = Object.assign(new EventEmitter(), {
    isUnlocked: jest.fn(() => true),
  });
  const events = new EventEmitter();
  const eventBus = {
    addEventListener: events.on.bind(events),
    removeEventListener: events.removeListener.bind(events),
    emit: jest.fn(events.emit.bind(events)),
  };
  const account = jest.fn((): { address: string } | null => ({
    address: 'account-1',
  }));
  const getSiteContext = jest.fn(():
    | { chainId: number; account?: { address: string } }
    | undefined => ({ chainId: 1 }));
  const dispose = attachTerminalSigningSessionBridge({
    service,
    keyringService,
    preferenceService: { getCurrentAccount: account },
    getSiteContext,
    eventBus,
  });
  const broadcast = (method: string, params?: unknown) =>
    events.emit(EVENTS.broadcastToUI, { method, params });
  const chain = (id: number) =>
    events.emit('rabby:chainChanged', {
      origin: 'https://app.example',
      chain: { id },
    });
  if (selectSite) chain(1);
  const permissionChanged = () =>
    broadcast('storeChanged', {
      bgStoreName: 'permission',
      changedKeys: ['dumpCache'],
    });
  const boundaries = {
    lock: () => keyringService.emit('lock'),
    unlock: () => keyringService.emit('unlock'),
    removedAccount: () => keyringService.emit('removedAccount', 'account-1'),
    account: () => {
      account.mockReturnValue({ address: 'account-2' });
      broadcast('accountsChanged');
    },
    cleared: () => {
      account.mockReturnValue(null);
      broadcast('storeChanged', {
        bgStoreName: 'preference',
        changedKeys: ['currentAccount'],
      });
    },
    chain: () => {
      getSiteContext.mockReturnValue({ chainId: 10 });
      chain(10);
    },
    siteAccount: () => {
      getSiteContext.mockReturnValue({
        chainId: 1,
        account: { address: 'site-account' },
      });
      permissionChanged();
    },
    lockBroadcast: () => broadcast(EVENTS.LOCK_WALLET),
    unlockBroadcast: () => broadcast(EVENTS.UNLOCK_WALLET),
  };
  const submit = () => service.submitRequest(adapterRequest);
  return {
    service,
    keyringService,
    sign,
    finish: () => finish({ signature: 'late' }),
    events,
    eventBus,
    broadcast,
    chain,
    account,
    getSiteContext,
    permissionChanged,
    boundaries,
    submit,
    dispose,
  };
}

describe('terminal wallet session bridge', () => {
  const names = [
    'lock',
    'unlock',
    'account',
    'removedAccount',
    'chain',
    'siteAccount',
    'cleared',
    'lockBroadcast',
    'unlockBroadcast',
  ] as const;
  it.each(names)(
    'expires the entire queue and revokes transfers on %s',
    async (name) => {
      for (const transfer of [false, true]) {
        const { service, submit, boundaries, sign, dispose } = setup();
        const { requestId, activeApproval } = submit();
        expect(submit().status).toBe('queued');
        const token = transfer
          ? service.beginHandoff(requestId, activeApproval!)
          : undefined;
        if (transfer) expect(token).toBeDefined();
        boundaries[name]();
        expect(service.listRequests().map((r) => r.status)).toEqual([
          'expired',
          'expired',
        ]);
        if (token)
          expect(service.claimHandoff(token.handoffId)).toBeUndefined();
        expect(await service.decideApproval(activeApproval!, 'confirm')).toBe(
          false
        );
        expect(sign).not.toHaveBeenCalled();
        dispose();
      }
    }
  );

  it.each(names)(
    'seals hardware execution and ignores late success on %s',
    async (name) => {
      const { service, submit, boundaries, sign, finish, dispose } = setup();
      const { requestId, activeApproval } = service.submitRequest({
        ...adapterRequest,
        approvalComponent: 'TerminalReview',
      });
      const pending = service.decideApproval(activeApproval!, 'confirm');
      expect(service.getRequest(requestId)?.status).toBe('signing');
      expect(submit().status).toBe('awaitingApproval');
      boundaries[name]();
      expect(service.listRequests().map((r) => r.status)).toEqual([
        'sealed',
        'expired',
      ]);
      finish();
      expect(await pending).toBe(false);
      expect(service.getRequest(requestId)?.status).toBe('sealed');
      expect(sign).toHaveBeenCalledTimes(1);
      dispose();
    }
  );

  it('requires an unlocked wallet, an account and a verified chain for fresh work', () => {
    const {
      keyringService,
      service,
      submit,
      boundaries,
      chain,
      account,
      getSiteContext,
      dispose,
    } = setup();
    boundaries.lock();
    expect(submit().status).toBe('expired');
    keyringService.isUnlocked.mockReturnValue(false);
    boundaries.unlockBroadcast();
    expect(submit().status).toBe('expired');
    keyringService.isUnlocked.mockReturnValue(true);
    boundaries.cleared();
    expect(submit().status).toBe('expired');
    account.mockReturnValue({ address: 'account-1' });
    getSiteContext.mockReturnValue(undefined);
    boundaries.unlock();
    expect(submit().status).toBe('expired');
    getSiteContext.mockReturnValue({ chainId: 1 });
    chain(10);
    expect(submit().status).toBe('expired');
    getSiteContext.mockImplementationOnce(() => {
      throw new Error('read failed');
    });
    chain(1);
    expect(submit().status).toBe('expired');
    boundaries.chain();
    expect(getSiteContext).toHaveBeenLastCalledWith('https://app.example');
    expect(submit().status).toBe('expired');
    expect(service.submitFixture(fixture, { chainId: 10 }).status).toBe(
      'awaitingApproval'
    );
    dispose();
  });

  it('starts locked without a site and ignores unrelated permission writes', () => {
    const {
      submit,
      chain,
      permissionChanged,
      service,
      getSiteContext,
      dispose,
    } = setup(false);
    expect(submit().status).toBe('expired');
    chain(1);
    const request = submit();
    expect(request.status).toBe('awaitingApproval');
    permissionChanged();
    expect(service.getRequest(request.requestId)).toEqual(request);
    getSiteContext.mockReturnValue(undefined);
    permissionChanged();
    expect(service.getRequest(request.requestId)?.status).toBe('expired');
    expect(submit().status).toBe('expired');
    dispose();
  });

  it('coalesces payload-free updates and detaches listeners and scheduled work', async () => {
    const {
      eventBus,
      events,
      service,
      submit,
      keyringService,
      dispose,
    } = setup();
    const first = submit();
    submit();
    await Promise.resolve();
    expect(eventBus.emit.mock.calls).toEqual([
      [EVENTS.broadcastToUI, { method: 'terminalSigningUpdated' }],
    ]);
    expect(service.getRequest(first.requestId)).toEqual(first);
    service.cancelRequest(first.requestId);
    dispose();
    dispose();
    expect(keyringService.eventNames()).toEqual([]);
    expect(events.eventNames()).toEqual([]);
    await Promise.resolve();
    submit();
    await Promise.resolve();
    expect(eventBus.emit).toHaveBeenCalledTimes(1);
  });

  it('recovers after a throwing UI transport', async () => {
    const { eventBus, submit, dispose } = setup();
    eventBus.emit.mockImplementationOnce(() => {
      throw new Error('closed');
    });
    submit();
    await Promise.resolve();
    expect(submit().status).toBe('queued');
    await Promise.resolve();
    expect(eventBus.emit).toHaveBeenCalledTimes(2);
    dispose();
  });
});

it('publishes completed transitions even when a subscriber throws', async () => {
  const service = new TerminalSigningService();
  const states: string[] = [];
  service.subscribe(() => {
    throw new Error('subscriber failed');
  });
  service.subscribe(async () => {
    throw new Error('async subscriber failed');
  });
  const unsubscribe = service.subscribe(() => {
    states.push(service.listRequests()[0]?.status ?? 'empty');
  });
  const { requestId, activeApproval } = service.submitFixture(fixture);
  service.beginHandoff(requestId, activeApproval!);
  service.failHandoff(requestId);
  const token = service.beginHandoff(
    requestId,
    service.getRequest(requestId)!.activeApproval!
  )!;
  service.claimHandoff(token.handoffId);
  service.reviseRequest(requestId, { signerKind: 'hardware' });
  service.updateAllowlist(cloneTerminalAllowlist());
  await service.decideApproval(
    service.getRequest(requestId)!.activeApproval!,
    'confirm'
  );
  expect(service.getRequest(requestId)?.outcomeReason).toBe('dryRun');
  service.resetForTesting();
  service.cancelRequest(service.submitFixture(fixture).requestId);
  service.onSessionBoundary({
    locked: true,
    chainId: 1,
    accountRef: 'account-1',
  });
  unsubscribe();
  service.resetForTesting();
  expect(states).toEqual([
    'awaitingApproval',
    'transferring',
    'awaitingApproval',
    'transferring',
    'awaitingApproval',
    'awaitingApproval',
    'awaitingApproval',
    'signing',
    'unavailable',
    'empty',
    'awaitingApproval',
    'cancelled',
    'cancelled',
  ]);
});

describe('terminal signer adapters', () => {
  it.each(['hardware', 'software'] as const)(
    'checks %s before invoking the port',
    async (kind) => {
      const create =
        kind === 'hardware'
          ? createHardwareSignerExecutor
          : createSoftwareSignerExecutor;
      const sign = jest
        .fn()
        .mockResolvedValueOnce({ signature: 'receipt' })
        .mockResolvedValueOnce({ txHash: 'hash' });
      const executor = create(sign);
      const request = new TerminalSigningService().submitRequest({
        ...adapterRequest,
        signerKind: kind,
      });
      expect(
        await executor.execute({
          ...request,
          signerKind: kind === 'hardware' ? 'software' : 'hardware',
        })
      ).toBe('uncertain');
      expect(sign).not.toHaveBeenCalled();
      expect(await executor.execute(request)).toBe('signed');
      expect(await executor.execute(request)).toBe('signed');
      expect(sign).toHaveBeenCalledTimes(2);
    }
  );

  it('settles only a confirmed hardware non-execution as deviceRejected', async () => {
    const service = new TerminalSigningService(
      createHardwareSignerExecutor(async () => rejection)
    );
    const request = service.submitRequest({
      ...adapterRequest,
      approvalComponent: 'TerminalReview',
    });
    expect(
      await service.decideApproval(request.activeApproval!, 'confirm')
    ).toBe(true);
    expect(service.getRequest(request.requestId)).toMatchObject({
      status: 'rejected',
      outcomeReason: 'deviceRejected',
    });
    const software = createSoftwareSignerExecutor(async () => rejection);
    expect(await software.execute({ ...request, signerKind: 'software' })).toBe(
      'uncertain'
    );
  });

  it.each([
    undefined,
    {},
    { signature: ' ' },
    { txHash: 123 },
    { code: 'DISCONNECTED' },
    { code: 'TIMEOUT', signature: 'ambiguous' },
    { ...rejection, confirmedNotExecuted: false },
    { ...rejection, txHash: 'conflict' },
    new Error('timeout'),
    Object.assign(new Error(), rejection),
  ])('never retries or signs for ambiguous outcome %#', async (result) => {
    const sign = jest.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    });
    const service = new TerminalSigningService(
      createHardwareSignerExecutor(sign)
    );
    const request = service.submitRequest({
      ...adapterRequest,
      approvalComponent: 'TerminalReview',
    });
    expect(
      await service.decideApproval(request.activeApproval!, 'confirm')
    ).toBe(false);
    expect(service.getRequest(request.requestId)).toMatchObject({
      status: 'uncertain',
      outcomeReason: 'unknownResult',
    });
    expect(sign).toHaveBeenCalledTimes(1);
  });
});
