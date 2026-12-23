import type { EventEmitter } from 'events';
import { EVENTS } from '@/constant/events';
import type eventBus from '@/eventBus';
import { BROADCAST_TO_UI_EVENTS } from '@/utils/broadcastToUI';
import type { TerminalSigningService } from './service';
import type { TerminalSigningSession } from './types';

interface SessionAccount {
  address: string;
  type?: string;
  brandName?: string;
}

interface SessionBridgeDeps {
  service: Pick<TerminalSigningService, 'subscribe' | 'onSessionBoundary'> &
    Partial<
      Pick<TerminalSigningService, 'listRequests' | 'expireRequestsForOrigin'>
    >;
  keyringService: Pick<EventEmitter, 'on' | 'removeListener'> & {
    isUnlocked(): boolean;
  };
  preferenceService: {
    getCurrentAccount(): SessionAccount | null | undefined;
  };
  eventBus: Pick<
    typeof eventBus,
    'addEventListener' | 'removeEventListener' | 'emit'
  >;
  getSiteContext(
    origin: string
  ):
    | {
        chainId: number;
        account?: SessionAccount | null;
      }
    | undefined;
}

// An incomplete session deliberately fails the service's session schema.
const locked: TerminalSigningSession = {
  locked: true,
  accountRef: '',
  chainId: 0,
};

// 2026-12-21 @jinming0618 approved read-only session invalidation and
// payload-free UI refresh only. No signing, key access or legacy approvals.
export function attachTerminalSigningSessionBridge({
  service,
  keyringService,
  preferenceService,
  eventBus,
  getSiteContext,
}: SessionBridgeDeps) {
  let origin: string | undefined;
  let disposed = false;
  let scheduled = false;

  let lastContext: string | undefined;
  // Track every concurrent external origin independently so disconnecting site A
  // still revokes A's pending approvals after site B hands off in the same session.
  const trackedOriginContexts = new Map<string, string>();

  const readOriginContext = (
    siteOrigin: string,
    expectedChainId?: number
  ): { session: TerminalSigningSession; context?: string } => {
    try {
      if (siteOrigin && keyringService.isUnlocked() === true) {
        const site = getSiteContext(siteOrigin);
        const current = preferenceService.getCurrentAccount();
        const account = site?.account ?? current;
        const accountRef = account?.address.trim().toLowerCase();
        const chainId = site?.chainId;
        if (
          current?.address.trim() &&
          accountRef &&
          chainId &&
          Number.isSafeInteger(chainId) &&
          chainId > 0 &&
          (expectedChainId === undefined || expectedChainId === chainId)
        ) {
          return {
            session: { locked: false, accountRef, chainId },
            context: JSON.stringify([
              accountRef,
              account?.type,
              account?.brandName,
              chainId,
            ]),
          };
        }
      }
    } catch {
      // A failed read must also invalidate the preceding session.
    }
    return { session: locked, context: undefined };
  };

  const invalidate = () => {
    lastContext = undefined;
    trackedOriginContexts.clear();
    service.onSessionBoundary(locked);
  };

  const reconcileTrackedOrigins = () => {
    const origins = new Set<string>(trackedOriginContexts.keys());
    const unsettled = service.listRequests?.() ?? [];
    for (const req of unsettled) {
      if (req.scope === 'external' && req.settledAt === undefined) {
        origins.add(req.origin);
      }
    }
    for (const siteOrigin of origins) {
      const expected = trackedOriginContexts.get(siteOrigin) ?? lastContext;
      const { context } = readOriginContext(siteOrigin);
      if (!context || (expected !== undefined && context !== expected)) {
        trackedOriginContexts.delete(siteOrigin);
        if (service.expireRequestsForOrigin) {
          service.expireRequestsForOrigin(siteOrigin);
        } else if (siteOrigin === origin) {
          invalidate();
          return;
        }
      }
    }
  };

  const sync = (
    expectedChainId?: number,
    permissionUpdate = false,
    preserveSameSession = false
  ) => {
    // Permission writes also include unrelated sites, visits and metadata.
    // They may revoke an active context, never reopen a locked session.
    if (permissionUpdate && !lastContext && trackedOriginContexts.size === 0)
      return;
    if (permissionUpdate) {
      reconcileTrackedOrigins();
    }
    const { session: next, context } = origin
      ? readOriginContext(origin, expectedChainId)
      : { session: locked, context: undefined };
    if (origin && context) {
      trackedOriginContexts.set(origin, context);
    }
    if (
      (permissionUpdate ||
        (preserveSameSession && lastContext !== undefined)) &&
      context === lastContext
    )
      return;
    lastContext = context;
    if (!context) {
      trackedOriginContexts.clear();
    }
    service.onSessionBoundary(next);
  };

  const onChain = (event?: {
    origin?: string;
    chain?: { id?: number };
    preserveSameSession?: boolean;
  }) => {
    origin = event?.origin;
    if (!origin || !event?.chain?.id) {
      origin = undefined;
      invalidate();
      return;
    }
    sync(event.chain.id, false, event.preserveSameSession === true);
  };
  const onBroadcast = (event?: {
    method?: string;
    params?: { bgStoreName?: string; changedKeys?: string[] };
  }) => {
    const { method, params } = event ?? {};
    if (
      method === BROADCAST_TO_UI_EVENTS.storeChanged &&
      params?.bgStoreName === 'permission'
    )
      sync(undefined, true);
    else if (method === EVENTS.LOCK_WALLET) invalidate();
    else if (
      method === EVENTS.UNLOCK_WALLET ||
      method === EVENTS.WALLET_STATUS_CHANGED ||
      method === BROADCAST_TO_UI_EVENTS.accountsChanged ||
      // setCurrentAccount(null) only emits the store update.
      (method === BROADCAST_TO_UI_EVENTS.storeChanged &&
        params?.bgStoreName === 'preference' &&
        Array.isArray(params.changedKeys) &&
        (params.changedKeys.includes('currentAccount') ||
          params.changedKeys.includes('isEnabledDappAccount')))
    )
      sync();
  };

  const scheduleRefresh = () => {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (disposed) return;
      try {
        eventBus.emit(EVENTS.broadcastToUI, {
          method: 'terminalSigningUpdated',
        });
      } catch {
        // A disconnected window must not interrupt the wallet.
      }
    });
  };

  let unsubscribe: (() => void) | undefined;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unsubscribe?.();
    keyringService.removeListener('lock', invalidate);
    keyringService.removeListener('unlock', sync);
    keyringService.removeListener('removedAccount', invalidate);
    eventBus.removeEventListener('rabby:chainChanged', onChain);
    eventBus.removeEventListener(EVENTS.broadcastToUI, onBroadcast);
  };
  try {
    keyringService.on('lock', invalidate);
    keyringService.on('unlock', sync);
    // The preference can still point at the removed account at this point.
    keyringService.on('removedAccount', invalidate);
    eventBus.addEventListener('rabby:chainChanged', onChain);
    eventBus.addEventListener(EVENTS.broadcastToUI, onBroadcast);
    sync();
    unsubscribe = service.subscribe(scheduleRefresh);
  } catch (error) {
    invalidate();
    dispose();
    throw error;
  }
  return dispose;
}
