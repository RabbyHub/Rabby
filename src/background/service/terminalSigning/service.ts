import { nanoid } from 'nanoid';
import { z } from 'zod';
import type {
  TerminalApprovalComponent,
  TerminalApprovalRef,
  TerminalHandoffToken,
  TerminalSignerExecutor,
  TerminalSigningInput,
  TerminalSigningIntent,
  TerminalSigningRequestView,
  TerminalSigningSession,
} from './types';

const label = z.string().trim().min(1).max(256);
const sessionSchema = z.strictObject({
  locked: z.boolean(),
  accountRef: label,
  chainId: z.number().int().positive(),
});
const intentSchema = z.strictObject({
  ...sessionSchema.omit({ locked: true }).shape,
  origin: label,
  scope: z.enum(['external', 'internal']),
  operation: label,
  action: label.optional(),
  signerKind: z.enum(['software', 'hardware']),
  summary: z.strictObject({
    title: label,
    description: z.string().trim().max(2048).optional(),
  }),
});
const inputSchema = intentSchema.extend({
  approvalComponent: z.enum(['Inline', 'DappPopup', 'TerminalReview']).optional(),
  agentSelfSigning: z.boolean().optional(),
});

interface Entry {
  view: TerminalSigningRequestView;
  component: TerminalApprovalComponent;
  epoch: number;
  generation: number;
  handoff?: TerminalHandoffToken;
}

type Outcome = Extract<
  TerminalSigningRequestView['status'],
  | 'rejected'
  | 'expired'
  | 'cancelled'
  | 'sealed'
  | 'signed'
  | 'unavailable'
  | 'uncertain'
>;

function evaluate(intent: TerminalSigningIntent, agentSelfSigning = false) {
  const actions = [intent.operation, intent.action];
  const grant = actions.includes('approveAgent');
  const agent = agentSelfSigning || actions.includes('agentSelfSigning');
  return {
    ...intent,
    riskLevel: grant ? 'high' : 'medium',
    policyDecision: agent ? 'unavailable' : 'review',
    policyReasons: [agent ? 'agentSelf' : grant ? 'agentGrant' : 'verifyIntent'],
    aiReview: { status: 'placeholder', redacted: true },
  } as const;
}

function snapshot({ view }: Entry): TerminalSigningRequestView {
  return {
    ...view,
    summary: { ...view.summary },
    policyReasons: [...view.policyReasons],
    aiReview: { ...view.aiReview },
    activeApproval: view.activeApproval && { ...view.activeApproval },
  };
}

// In-memory simulation only. Never report a successful signature for a dry run.
const dryRun: TerminalSignerExecutor = { execute: async () => 'dryRun' };

export class TerminalSigningService {
  private readonly entries = new Map<string, Entry>();
  private active?: Entry;
  private sessionEpoch = 0;
  // Before the first boundary this service runs in a synthetic session.
  private session?: TerminalSigningSession | null;

  constructor(private readonly executor: TerminalSignerExecutor = dryRun) {}

  submitRequest(input: TerminalSigningInput): TerminalSigningRequestView {
    const { approvalComponent, agentSelfSigning, ...intent } = inputSchema.parse(
      input
    );
    const now = Date.now();
    const entry: Entry = {
      view: {
        ...evaluate(intent, agentSelfSigning),
        requestId: nanoid(),
        stepId: nanoid(),
        status: 'queued',
        revision: 1,
        createdAt: now,
        updatedAt: now,
      },
      component:
        approvalComponent ?? (intent.scope === 'external' ? 'DappPopup' : 'Inline'),
      generation: 0,
      epoch: this.sessionEpoch,
    };
    this.entries.set(entry.view.requestId, entry);
    this.enqueue(entry);
    return snapshot(entry);
  }

  private inSession({ epoch, view }: Entry) {
    const session = this.session;
    return (
      epoch === this.sessionEpoch &&
      (session === undefined ||
        (session !== null &&
          !session.locked &&
          session.accountRef === view.accountRef &&
          session.chainId === view.chainId))
    );
  }

  private enqueue(entry: Entry) {
    if (entry.view.policyDecision === 'unavailable') {
      this.settle(entry, 'unavailable');
    } else if (!this.inSession(entry)) {
      this.settle(entry, 'expired', 'sessionChanged');
    } else if (!this.active || this.active === entry) {
      this.activate(entry);
    }
  }

  private activate(entry: Entry) {
    const { requestId, stepId, revision } = entry.view;
    this.active = entry;
    entry.handoff = undefined;
    entry.view = {
      ...entry.view,
      status: 'awaitingApproval',
      updatedAt: Date.now(),
      activeApproval: {
        requestId,
        stepId,
        revision,
        approvalId: nanoid(),
        approvalComponent: entry.component,
        ownerGeneration: ++entry.generation,
      },
    };
  }

  private settle(
    entry: Entry,
    status: Outcome,
    outcomeReason?: TerminalSigningRequestView['outcomeReason']
  ) {
    const now = Date.now();
    entry.handoff = undefined;
    entry.view = {
      ...entry.view,
      status,
      activeApproval: undefined,
      updatedAt: now,
      settledAt: now,
      outcomeReason,
    };
    if (this.active === entry) {
      this.active = undefined;
      for (const next of this.entries.values()) {
        if (next.view.status === 'queued') {
          this.activate(next);
          break;
        }
      }
    }
  }

  private matches(entry: Entry, ref: TerminalApprovalRef) {
    const current = entry.view.activeApproval;
    return (
      entry === this.active &&
      entry.view.status === 'awaitingApproval' &&
      this.inSession(entry) &&
      !!current &&
      current.requestId === ref?.requestId &&
      current.stepId === ref.stepId &&
      current.approvalId === ref.approvalId &&
      current.approvalComponent === ref.approvalComponent &&
      current.revision === ref.revision &&
      current.ownerGeneration === ref.ownerGeneration
    );
  }

  async decideApproval(ref: TerminalApprovalRef, decision: 'confirm' | 'reject') {
    const entry = this.active;
    if (!entry || !this.matches(entry, ref)) return false;
    if (decision === 'reject') {
      this.settle(entry, 'rejected');
      return true;
    }
    if (decision !== 'confirm') return false;

    // Consume before invoking even a synchronous or re-entrant adapter.
    entry.view = {
      ...entry.view,
      status: 'signing',
      activeApproval: undefined,
      updatedAt: Date.now(),
    };
    let result: Awaited<ReturnType<TerminalSignerExecutor['execute']>>;
    try {
      result = await this.executor.execute(snapshot(entry));
    } catch {
      if (this.inSession(entry)) this.settle(entry, 'uncertain', 'unknownResult');
      return false;
    }
    if (!this.inSession(entry)) return false;
    if (result === 'signed') this.settle(entry, 'signed');
    else if (result === 'dryRun') this.settle(entry, 'unavailable', 'dryRun');
    else {
      this.settle(entry, 'uncertain', 'unknownResult');
      return false;
    }
    return true;
  }

  beginHandoff(requestId: string, sourceRef: TerminalApprovalRef) {
    const entry = this.active;
    if (
      !entry ||
      entry.view.requestId !== requestId ||
      entry.component !== 'DappPopup' ||
      !this.matches(entry, sourceRef)
    ) {
      return;
    }

    const now = Date.now();
    entry.handoff = {
      requestId,
      handoffId: nanoid(),
      revision: entry.view.revision,
      expiresAt: now + 30_000,
    };
    entry.view = {
      ...entry.view,
      status: 'transferring',
      activeApproval: undefined,
      updatedAt: now,
    };
    return { ...entry.handoff };
  }

  claimHandoff(handoffId: string) {
    this.checkTimeout();
    const entry = this.active;
    if (
      !entry?.handoff ||
      entry.handoff.handoffId !== handoffId ||
      entry.handoff.revision !== entry.view.revision ||
      !this.inSession(entry)
    ) {
      return;
    }
    entry.component = 'TerminalReview';
    this.activate(entry);
    return snapshot(entry);
  }

  failHandoff(requestId: string) {
    const entry = this.active;
    if (!entry?.handoff || entry.view.requestId !== requestId) return false;
    this.activate(entry);
    return true;
  }

  private checkTimeout() {
    const token = this.active?.handoff;
    if (token && Date.now() >= token.expiresAt) this.failHandoff(token.requestId);
  }

  private canRevise({ view }: Entry) {
    return (
      view.status === 'queued' ||
      view.status === 'awaitingApproval' ||
      view.status === 'transferring'
    );
  }

  reviseRequest(requestId: string, patch: Partial<TerminalSigningIntent>) {
    const entry = this.entries.get(requestId);
    if (!entry || !this.canRevise(entry)) return;
    const intent = intentSchema.parse({
      ...intentSchema.strip().parse(entry.view),
      ...intentSchema.partial().parse(patch),
    });
    entry.handoff = undefined;
    entry.view = {
      ...entry.view,
      ...evaluate(intent),
      revision: entry.view.revision + 1,
      activeApproval: undefined,
      updatedAt: Date.now(),
    };
    this.enqueue(entry);
    return snapshot(entry);
  }

  cancelRequest(requestId: string) {
    const entry = this.entries.get(requestId);
    if (!entry || !this.canRevise(entry)) return false;
    this.settle(entry, 'cancelled');
    return true;
  }

  onSessionBoundary(nextSession: TerminalSigningSession) {
    ++this.sessionEpoch;
    // Detach the queue first so expiring its head cannot promote an old request.
    this.active = undefined;
    for (const entry of this.entries.values()) {
      if (entry.view.settledAt === undefined) {
        this.settle(
          entry,
          entry.view.status === 'signing' ? 'sealed' : 'expired',
          'sessionChanged'
        );
      }
    }
    // An incomplete boundary (e.g. no account while locked) must not
    // leave the previous unlocked session usable by new requests.
    this.session = sessionSchema.safeParse(nextSession).data ?? null;
  }

  listRequests() {
    this.checkTimeout();
    return Array.from(this.entries.values(), snapshot);
  }

  getRequest(requestId: string) {
    this.checkTimeout();
    const entry = this.entries.get(requestId);
    return entry && snapshot(entry);
  }
}

export const terminalSigningService = new TerminalSigningService();
