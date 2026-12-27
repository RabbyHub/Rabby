import { schedulerFor, Batch, SigningBusy } from './scheduler';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { cloneTerminalAllowlist } from './allowlist';
import type { TerminalAllowlistConfig } from './allowlist';
import {
  buildFixtureInput,
  TERMINAL_FIXTURE_ALLOWLIST,
  TERMINAL_SIGNING_FIXTURES,
} from './fixtures';
import type { TerminalFixtureOverrides } from './fixtures';
import { evaluateSigningPolicy } from './policy';
import { isSigningKind, SIGNING_REGISTRY, signingOperation } from './registry';
import type { TerminalSigningData } from './registry';
import {
  cancelTerminalSigningHardware,
  quoteTerminalGas,
  clearTerminalSigningVault,
  terminalPayloadExecutor,
} from './signedReceiptVault';
import { validateTerminalGasOverride } from './txExecutor';
import type {
  TerminalApprovalComponent,
  TerminalApprovalRef,
  TerminalDecideOptions,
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
  origin: z
    .string()
    .min(1)
    .max(256)
    .refine((value) => value === value.trim()),
  scope: z.enum(['external', 'internal']),
  callerSurface: z.enum(['terminalWebsite', 'browserDapp']).optional(),
  operation: label,
  action: label.optional(),
  signerKind: z.enum(['software', 'hardware']),
  summary: z.strictObject({
    title: label,
    description: z.string().trim().max(2048).optional(),
  }),
});
const hardwareDeviceSchema = z.strictObject({
  keyringType: label,
  brandName: label.optional(),
});
const inputSchema = intentSchema
  .partial({ operation: true, summary: true })
  .extend({
    signingKind: z.string().optional(),
    payload: z.unknown().optional(),
    approvalComponent: z
      .enum(['Inline', 'DappPopup', 'TerminalReview'])
      .optional(),
    agentSelfSigning: z.boolean().optional(),
    hardwareDevice: hardwareDeviceSchema.optional(),
    confirmBlockedReason: z
      .enum(['extraFeeProtection', 'securityEngine'])
      .optional(),
  });

type RequestInput = z.output<typeof inputSchema>;

interface Entry {
  internalBinding?: {
    batch?: Batch;
    index?: number;
    accountRef: string;
    chainId: number;
    origin: string;
  };
  input: RequestInput;
  readonly fixture: boolean;
  view: TerminalSigningRequestView;
  component: TerminalApprovalComponent;
  epoch: number;
  generation: number;
  handoff?: TerminalHandoffToken;
}

type Outcome = Extract<
  TerminalSigningRequestView['status'],
  | 'blocked'
  | 'rejected'
  | 'expired'
  | 'cancelled'
  | 'sealed'
  | 'signed'
  | 'unavailable'
  | 'uncertain'
>;

function prepare(
  raw: unknown,
  allowlist: TerminalAllowlistConfig,
  fixture: boolean
) {
  const input = inputSchema.parse(raw);
  if (input.scope === 'external') input.callerSurface ??= 'browserDapp';
  const {
    approvalComponent,
    agentSelfSigning,
    hardwareDevice,
    confirmBlockedReason,
    payload,
    signingKind,
    ...context
  } = input;
  let intent: TerminalSigningIntent;
  if (isSigningKind(signingKind)) {
    const checked = SIGNING_REGISTRY[signingKind].inspect(payload);
    if (!checked || checked.payload.chainId !== input.chainId) {
      throw new Error('Invalid terminal signing payload or chain');
    }
    // Keep a private validated copy, never the caller's object or display hints.
    input.payload = checked.payload;
    intent = {
      ...context,
      operation: signingOperation(signingKind),
      action: signingKind,
      summary: checked.summary,
    };
  } else if (signingKind !== undefined) {
    intent = {
      ...context,
      operation: signingKind,
      summary: { title: 'Unsupported signing request' },
    };
  } else {
    if (payload !== undefined) throw new Error('Missing signing kind');
    intent = intentSchema.parse(context);
  }
  // Only dry-run entries see the synthetic targets, including on re-evaluation.
  const policy = evaluateSigningPolicy(
    input,
    fixture
      ? {
          ...allowlist,
          trustedDappOrigins: TERMINAL_FIXTURE_ALLOWLIST.trustedDappOrigins,
          contractsByChain: {
            ...TERMINAL_FIXTURE_ALLOWLIST.contractsByChain,
            ...allowlist.contractsByChain,
          },
          blockedAddresses: [
            ...TERMINAL_FIXTURE_ALLOWLIST.blockedAddresses,
            ...allowlist.blockedAddresses,
          ],
        }
      : allowlist
  );
  return {
    input,
    fields: {
      ...intent,
      signingKind: isSigningKind(signingKind) ? signingKind : undefined,
      riskLevel: policy.riskLevel,
      policyDecision: policy.decision,
      policyReasons: policy.reasons,
      policyVersion: policy.policyVersion,
      allowlistMatch: policy.allowlistMatch,
      ...(policy.actionTitle ? { actionLabel: policy.actionTitle } : {}),
      ...(context.signerKind === 'hardware' && hardwareDevice
        ? { hardwareDevice: { ...hardwareDevice } }
        : {}),
      ...(confirmBlockedReason ? { confirmBlockedReason } : {}),
      aiReview: { status: 'placeholder', redacted: true } as const,
    },
  };
}

function snapshot({ view }: Entry): TerminalSigningRequestView {
  return {
    ...view,
    ...(view.batchStep && { batchStep: { ...view.batchStep } }),
    summary: { ...view.summary },
    policyReasons: [...view.policyReasons],
    aiReview: { ...view.aiReview },
    activeApproval: view.activeApproval && { ...view.activeApproval },
    hardwareDevice: view.hardwareDevice && { ...view.hardwareDevice },
  };
}

const TERMINAL_OUTCOME_SET = new Set<string>([
  'blocked',
  'rejected',
  'expired',
  'cancelled',
  'sealed',
  'signed',
  'unavailable',
  'uncertain',
]);

function isTerminalOutcome(status: string): status is Outcome {
  return TERMINAL_OUTCOME_SET.has(status);
}

// In-memory simulation only. Never report a successful signature for a dry run.
const dryRun: TerminalSignerExecutor = { execute: async () => 'dryRun' };

export class TerminalSigningService {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private readonly settledListeners = new Set<
    (view: TerminalSigningRequestView) => void
  >();
  private active?: Entry;
  private sessionEpoch = 0;
  // Internal requests bind a signing chain for each execution. Only a wallet
  // boundary or policy change invalidates work waiting outside the coordinator.
  private walletEpoch = 0;
  private readonly instanceId = nanoid();
  get walletRevision() {
    return `${this.instanceId}:${this.walletEpoch}:${this.allowlist.policyVersion}`;
  }
  captureWalletSession() {
    const epoch = this.walletEpoch;
    const version = this.allowlist.policyVersion;
    return () => {
      if (
        epoch !== this.walletEpoch ||
        version !== this.allowlist.policyVersion
      ) {
        throw new Error('Terminal signing session changed');
      }
    };
  }
  // Before the first boundary this service runs in a synthetic session.
  private session?: TerminalSigningSession | null;

  private allowlist: TerminalAllowlistConfig;

  constructor(
    private readonly executor: TerminalSignerExecutor = dryRun,
    allowlist?: TerminalAllowlistConfig
  ) {
    this.allowlist = cloneTerminalAllowlist(allowlist);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeSettled(
    listener: (view: TerminalSigningRequestView) => void
  ): () => void {
    this.settledListeners.add(listener);
    return () => {
      this.settledListeners.delete(listener);
    };
  }

  private notifySettled(view: TerminalSigningRequestView) {
    for (const listener of Array.from(this.settledListeners)) {
      try {
        listener(view);
      } catch {
        // Persistence observers cannot interrupt signing or session invalidation.
      }
    }
  }

  // Restore read-only closed history from persistent storage on SW startup.
  // Never restores pending approvals, handoffs, or active queue slots.
  hydrateSettledHistory(views: readonly TerminalSigningRequestView[]): number {
    let added = 0;
    for (const view of views) {
      if (
        !view ||
        typeof view.requestId !== 'string' ||
        !view.requestId ||
        this.entries.has(view.requestId) ||
        view.settledAt === undefined ||
        !Number.isFinite(view.settledAt) ||
        view.settledAt <= 0 ||
        view.activeApproval !== undefined ||
        !isTerminalOutcome(view.status)
      ) {
        continue;
      }
      const entry: Entry = {
        input: {
          origin: view.origin,
          scope: view.scope,
          callerSurface: view.callerSurface,
          operation: view.operation,
          action: view.action,
          accountRef: view.accountRef,
          chainId: view.chainId,
          signerKind: view.signerKind,
          summary: { ...view.summary },
          signingKind: view.signingKind,
        },
        fixture: false,
        view: {
          ...view,
          summary: { ...view.summary },
          policyReasons: [...view.policyReasons],
          aiReview: { ...view.aiReview, redacted: true },
          activeApproval: undefined,
          ...(view.hardwareDevice
            ? { hardwareDevice: { ...view.hardwareDevice } }
            : {}),
        },
        component: 'TerminalReview',
        epoch: -1,
        generation: 0,
      };
      this.entries.set(entry.view.requestId, entry);
      added++;
    }
    if (added > 0) this.notify();
    return added;
  }

  // Publish only complete transitions, never intermediate queue promotions.
  private notify() {
    for (const listener of Array.from(this.listeners)) {
      try {
        const result: unknown = listener();
        if (result instanceof Promise) void result.catch(() => undefined);
      } catch {
        // Observers cannot interrupt signing or session invalidation.
      }
    }
  }

  submitFixture(fixtureId: string, overrides?: TerminalFixtureOverrides) {
    return this.submit(buildFixtureInput(fixtureId, overrides), true);
  }

  private assertHarnessEnabled() {
    // The debug build also sets DEBUG=true with BUILD_ENV=PRO.
    if (process.env.BUILD_ENV !== 'DEV' || this.executor !== dryRun) {
      throw new Error('Terminal signing harness disabled');
    }
  }

  listTerminalSigningFixtures = () => {
    this.assertHarnessEnabled();
    return TERMINAL_SIGNING_FIXTURES.map(
      ({ id, label, category, expectedDecision, expectedRiskLevel }) => ({
        id,
        label,
        category,
        expectedDecision,
        expectedRiskLevel,
      })
    );
  };

  submitTerminalSigningFixture = (
    fixtureId: string,
    approvalComponent: 'TerminalReview' | 'DappPopup' = 'TerminalReview'
  ) => {
    this.assertHarnessEnabled();
    if (
      approvalComponent !== 'TerminalReview' &&
      approvalComponent !== 'DappPopup'
    ) {
      throw new Error('Invalid fixture approval component');
    }
    const session = this.session;
    return this.submitFixture(fixtureId, {
      approvalComponent,
      ...(session && {
        accountRef: session.accountRef,
        chainId: session.chainId,
      }),
    });
  };

  simulateTerminalSigningHandoff = (fixtureId: string) => {
    this.assertHarnessEnabled();
    // A queued popup has no source approval to transfer.
    if (
      this.active ||
      Array.from(this.entries.values()).some(
        (entry) => entry.view.settledAt === undefined
      )
    )
      throw new Error('A signing request is already active');
    const { requestId, activeApproval } = this.submitTerminalSigningFixture(
      fixtureId,
      'DappPopup'
    );
    const token =
      activeApproval && this.beginHandoff(requestId, activeApproval);
    if (!token) throw new Error('Fixture cannot be handed off');
    return { requestId, handoffId: token.handoffId };
  };

  simulateTerminalSigningSessionBoundary = (
    kind: 'lock' | 'unlock' | 'switchAccount' | 'switchChain'
  ) => {
    this.assertHarnessEnabled();
    const next = {
      locked: false,
      accountRef: 'account-1',
      chainId: 1,
      ...this.session,
    };
    switch (kind) {
      case 'lock':
      case 'unlock':
        next.locked = kind === 'lock';
        break;
      case 'switchAccount':
        next.accountRef =
          next.accountRef === 'account-1' ? 'account-2' : 'account-1';
        break;
      case 'switchChain':
        next.chainId = next.chainId === 1 ? 10 : 1;
        break;
      default:
        throw new Error('Unknown simulated session boundary');
    }
    this.onSessionBoundary(next);
    return next;
  };

  bumpTerminalSigningPolicyVersion = () => {
    this.assertHarnessEnabled();
    this.updateAllowlist({
      ...this.allowlist,
      policyVersion: this.allowlist.policyVersion + 1,
    });
    return this.allowlist.policyVersion;
  };

  resetTerminalSigningHarness = () => {
    this.assertHarnessEnabled();
    this.resetForTesting();
  };

  resetForTesting() {
    ++this.sessionEpoch;
    if (this === terminalSigningService) clearTerminalSigningVault();
    this.active = undefined;
    this.entries.clear();
    this.session = undefined;
    this.allowlist = cloneTerminalAllowlist();
    this.notify();
  }

  submitRequest(input: TerminalSigningInput): TerminalSigningRequestView {
    return this.submit(input, false);
  }

  submitBoundInternal(
    input: TerminalSigningInput,
    batch?: Batch,
    index?: number
  ) {
    if (input.scope !== 'internal') throw new Error('Invalid scope');
    return this.submit(input, false, {
      batch,
      index,
      accountRef: input.accountRef,
      chainId: input.chainId,
      origin: input.origin,
    });
  }

  private submit(
    input: TerminalSigningInput,
    fixture: boolean,
    internalBinding?: Entry['internalBinding']
  ) {
    const prepared = prepare(input, this.allowlist, fixture);
    const now = Date.now();
    const entry: Entry = {
      input: prepared.input,
      internalBinding,
      fixture,
      view: {
        ...prepared.fields,
        ...(internalBinding?.batch &&
          internalBinding.index !== undefined && {
            batchStep: {
              batchId: internalBinding.batch.batchId,
              index: internalBinding.index,
              total: internalBinding.batch.steps,
            },
          }),
        requestId: nanoid(),
        stepId: nanoid(),
        status: 'queued',
        revision: 1,
        createdAt: now,
        updatedAt: now,
      },
      component:
        prepared.input.approvalComponent ??
        (prepared.input.scope === 'external' ? 'DappPopup' : 'Inline'),
      generation: 0,
      epoch: this.sessionEpoch,
    };
    this.entries.set(entry.view.requestId, entry);
    this.enqueue(entry);
    this.notify();
    return this.viewOf(entry);
  }

  private inSession({ epoch, view, internalBinding }: Entry) {
    if (internalBinding)
      return (
        epoch === this.sessionEpoch &&
        view.scope === 'internal' &&
        view.accountRef === internalBinding.accountRef &&
        view.chainId === internalBinding.chainId &&
        view.origin === internalBinding.origin
      );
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
    if (entry.view.policyDecision === 'deny') {
      this.settle(entry, 'blocked');
    } else if (entry.view.policyDecision === 'unavailable') {
      this.settle(entry, 'unavailable');
    } else if (!this.inSession(entry)) {
      this.settle(entry, 'expired', 'sessionChanged');
    } else if (
      entry.component === 'TerminalReview' ||
      !this.active ||
      this.active === entry
    ) {
      this.activate(entry);
    }
  }

  private activate(entry: Entry) {
    const { requestId, stepId, revision } = entry.view;
    if (entry.component !== 'TerminalReview') {
      this.active = entry;
    }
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
    delete entry.input.payload;
    const { hardwareStage: _stage, ...viewWithoutStage } = entry.view;
    entry.view = {
      ...viewWithoutStage,
      status,
      activeApproval: undefined,
      updatedAt: now,
      settledAt: now,
      outcomeReason,
    };
    if (!entry.fixture) {
      this.notifySettled(this.viewOf(entry));
    }
    if (this.active === entry) {
      this.active = undefined;
      for (const next of this.entries.values()) {
        if (next.view.status === 'queued') {
          if (!this.inSession(next)) {
            this.settle(next, 'expired', 'sessionChanged');
            continue;
          }
          this.activate(next);
          break;
        }
      }
    }
  }

  private matches(entry: Entry, ref: TerminalApprovalRef) {
    const current = entry.view.activeApproval;
    return (
      (entry === this.active || entry.component === 'TerminalReview') &&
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

  private executorFor(entry: Entry): TerminalSignerExecutor {
    // Fixture provenance is assigned before enqueue and survives revisions
    // and simulated handoffs. It cannot be supplied through a request field.
    if (entry.fixture) return dryRun;
    if (
      this === terminalSigningService &&
      (entry.component === 'TerminalReview' ||
        (entry.component === 'Inline' && entry.view.scope === 'internal'))
    )
      return terminalPayloadExecutor(entry.view) ?? dryRun;
    return this.executor;
  }

  async quoteGas(ref: TerminalApprovalRef, raw: unknown) {
    const entry = ref?.requestId ? this.entries.get(ref.requestId) : undefined;
    if (
      !entry ||
      !this.matches(entry, ref) ||
      entry.fixture ||
      ref.approvalComponent !== 'TerminalReview' ||
      entry.view.scope !== 'external' ||
      entry.view.signingKind !== 'eth_sendTransaction'
    )
      return;
    const gas = validateTerminalGasOverride(raw);
    if (!gas) return;
    const quote = await quoteTerminalGas(entry.view, gas, ref.approvalId);
    return this.matches(entry, ref) ? quote : undefined;
  }

  async decideWithStatus(
    ref: TerminalApprovalRef,
    decision: 'confirm' | 'reject',
    options?: TerminalDecideOptions
  ) {
    let busy = false;
    const accepted = await this.decideApproval(ref, decision, options, () => {
      busy = true;
    });
    return { accepted, busy };
  }

  async decideApproval(
    ref: TerminalApprovalRef,
    decision: 'confirm' | 'reject',
    options?: TerminalDecideOptions,
    onBusy?: () => void
  ) {
    const entry = ref?.requestId ? this.entries.get(ref.requestId) : undefined;
    if (!entry || !this.matches(entry, ref)) return false;
    // Eligibility is a classification, never consent from a website or popup.
    if (
      decision === 'confirm' &&
      (entry.view.confirmBlockedReason ||
        (entry.view.scope === 'external' &&
          ref.approvalComponent !== 'TerminalReview'))
    )
      return false;

    let validatedOptions:
      | (TerminalDecideOptions & { approvalId?: string })
      | undefined;
    if (
      options !== undefined &&
      (!options ||
        typeof options !== 'object' ||
        Array.isArray(options) ||
        Object.keys(options).some(
          (k) => k !== 'payment' && k !== 'gasOverride'
        ))
    )
      return false;
    if (options?.payment !== undefined && options.gasOverride === undefined)
      return false;
    if (options?.gasOverride !== undefined) {
      if (
        decision !== 'confirm' ||
        ref.approvalComponent !== 'TerminalReview' ||
        entry.view.signingKind !== 'eth_sendTransaction'
      ) {
        return false;
      }
      const gasOverride = validateTerminalGasOverride(options.gasOverride);
      if (!gasOverride) return false;
      validatedOptions = { gasOverride };
      if (options.payment !== undefined) {
        const payment = z
          .union([
            z.strictObject({ method: z.literal('native') }),
            z.strictObject({
              method: z.enum(['gasAccount', 'gasless']),
              quoteId: z.string().min(1).max(128),
            }),
          ])
          .safeParse(options.payment);
        if (
          !payment.success ||
          entry.fixture ||
          entry.view.scope !== 'external' ||
          this.executorFor(entry) === dryRun
        )
          return false;
        validatedOptions = {
          gasOverride,
          payment: payment.data,
          approvalId: ref.approvalId,
        };
      }
    }
    if (decision === 'reject') {
      this.settle(entry, 'rejected');
      this.notify();
      return true;
    }
    if (decision !== 'confirm') return false;

    if (this.active?.handoff) {
      onBusy?.();
      return false;
    }
    let release: () => void;
    try {
      release = schedulerFor(this).enter(
        entry.internalBinding?.batch,
        entry.internalBinding?.index
      );
    } catch (error) {
      if (error instanceof SigningBusy) {
        onBusy?.();
        return false;
      }
      throw error;
    }
    try {
      // Consume before invoking even a synchronous or re-entrant adapter.
      const {
        hardwareError: _prevError,
        hardwareErrorCode: _prevCode,
        ...signingBaseView
      } = entry.view;
      entry.view = {
        ...signingBaseView,
        status: 'signing',
        activeApproval: undefined,
        ...(entry.view.signerKind === 'hardware'
          ? { hardwareStage: 'connecting' as const }
          : {}),
        updatedAt: Date.now(),
      };
      this.notify();
      if (!this.inSession(entry) || entry.view.status !== 'signing')
        return false;
      let hardwareError: string | undefined;
      let hardwareErrorCode: TerminalSigningRequestView['hardwareErrorCode'];
      const executeOptions =
        entry.view.signerKind === 'hardware'
          ? {
              ...validatedOptions,
              onHardwareStage: (
                stage: NonNullable<TerminalSigningRequestView['hardwareStage']>
              ) => {
                if (!this.inSession(entry) || entry.view.status !== 'signing')
                  return;
                if (entry.view.hardwareStage === stage) return;
                entry.view = {
                  ...entry.view,
                  hardwareStage: stage,
                  updatedAt: Date.now(),
                };
                this.notify();
              },
              onHardwareErrorCode: (
                code: NonNullable<
                  TerminalSigningRequestView['hardwareErrorCode']
                >
              ) => {
                if (!this.inSession(entry) || entry.view.status !== 'signing')
                  return;
                hardwareErrorCode = code;
              },
              onHardwareError: (message: string) => {
                if (!this.inSession(entry) || entry.view.status !== 'signing')
                  return;
                hardwareError = message;
              },
              onHardwareQRReady: () => {
                if (!this.inSession(entry) || entry.view.status !== 'signing')
                  return;
                this.notify();
              },
            }
          : validatedOptions;
      let verifiedHash: string | undefined;
      let result: Awaited<ReturnType<TerminalSignerExecutor['execute']>>;
      try {
        result = await this.executorFor(entry).execute(
          snapshot(entry),
          entry.view.batchStep
            ? {
                ...executeOptions,
                onBatchHash: (hash: string) => {
                  verifiedHash = hash;
                },
              }
            : executeOptions
        );
      } catch {
        result = 'uncertain';
      }
      if (!this.inSession(entry) || entry.view.status !== 'signing')
        return false;
      if (
        result === 'retryable' &&
        entry.view.signerKind === 'hardware' &&
        entry.view.hardwareStage !== 'broadcasting'
      ) {
        // Definite pre-broadcast failure: keep the pending DApp RPC alive and issue
        // a fresh 6-field approval reference so the user can fix the device and retry.
        const { hardwareStage: _stage, ...restView } = entry.view;
        entry.view = {
          ...restView,
          ...(hardwareErrorCode ? { hardwareErrorCode } : {}),
          ...(hardwareError ? { hardwareError } : {}),
        };
        this.activate(entry);
        this.notify();
        return false;
      }
      if (result !== 'signed') {
        entry.view = {
          ...entry.view,
          ...(hardwareErrorCode ? { hardwareErrorCode } : {}),
          ...(hardwareError ? { hardwareError } : {}),
        };
      }
      if (result === 'signed' && entry.view.batchStep && verifiedHash) {
        entry.view = {
          ...entry.view,
          batchStep: { ...entry.view.batchStep, hash: verifiedHash },
        };
      }
      if (result === 'signed') this.settle(entry, 'signed');
      else if (result === 'dryRun') this.settle(entry, 'unavailable', 'dryRun');
      else if (result === 'rejected' && entry.view.signerKind === 'hardware')
        this.settle(entry, 'rejected', 'deviceRejected');
      else if (
        result === 'rejected' &&
        entry.view.signingKind === 'eth_sendTransaction'
      )
        this.settle(entry, 'rejected');
      else {
        this.settle(entry, 'uncertain', 'unknownResult');
        this.notify();
        return false;
      }
      this.notify();
      return true;
    } finally {
      release();
    }
  }

  beginHandoff(requestId: string, sourceRef: TerminalApprovalRef) {
    if (schedulerFor(this).busy) return;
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
    const token = { ...entry.handoff };
    this.notify();
    return token;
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
    this.active = undefined;
    this.activate(entry);
    for (const next of this.entries.values()) {
      if (next.view.status === 'queued') {
        if (!this.inSession(next)) {
          this.settle(next, 'expired', 'sessionChanged');
          continue;
        }
        this.activate(next);
        if (this.active) break;
      }
    }
    this.notify();
    return this.viewOf(entry);
  }

  failHandoff(requestId: string) {
    const entry = this.active;
    if (!entry?.handoff || entry.view.requestId !== requestId) return false;
    if (!this.inSession(entry)) {
      this.settle(entry, 'expired', 'sessionChanged');
      this.notify();
      return false;
    }
    this.activate(entry);
    this.notify();
    return true;
  }

  private checkTimeout() {
    const token = this.active?.handoff;
    if (token && Date.now() >= token.expiresAt)
      this.failHandoff(token.requestId);
  }

  private canRevise({ view }: Entry) {
    return (
      view.status === 'queued' ||
      view.status === 'awaitingApproval' ||
      view.status === 'transferring'
    );
  }

  private replacePending(entry: Entry, prepared: ReturnType<typeof prepare>) {
    entry.input = prepared.input;
    entry.handoff = undefined;
    entry.view = {
      ...entry.view,
      ...prepared.fields,
      status: 'queued',
      revision: entry.view.revision + 1,
      activeApproval: undefined,
      updatedAt: Date.now(),
    };
    this.enqueue(entry);
  }

  reviseRequest(
    requestId: string,
    patch: Partial<Omit<TerminalSigningIntent, 'callerSurface'>> & {
      payload?: TerminalSigningData['payload'];
    }
  ) {
    const entry = this.entries.get(requestId);
    if (!entry || !this.canRevise(entry)) return;
    const changes = intentSchema
      .omit({ callerSurface: true })
      .partial()
      .extend({ payload: z.unknown().optional() })
      .parse(patch);
    this.replacePending(
      entry,
      prepare({ ...entry.input, ...changes }, this.allowlist, entry.fixture)
    );
    this.notify();
    return this.viewOf(entry);
  }

  getAllowlist() {
    return cloneTerminalAllowlist(this.allowlist);
  }

  updateAllowlist(next: TerminalAllowlistConfig) {
    const allowlist = cloneTerminalAllowlist(next);
    allowlist.policyVersion = z
      .int()
      .positive()
      .parse(Math.max(this.allowlist.policyVersion + 1, next.policyVersion));

    // Stage the entire queue before swapping policies. Never promote a stale
    // queued approval while blocking its predecessor. Execution already started
    // retains its slot and cannot be retried by a policy change.
    const pending = Array.from(this.entries.values())
      .filter((entry) => this.canRevise(entry))
      .map((entry) => ({
        entry,
        prepared: prepare(entry.input, allowlist, entry.fixture),
      }));
    this.allowlist = allowlist;
    if (this.active && this.canRevise(this.active)) this.active = undefined;
    for (const { entry, prepared } of pending)
      this.replacePending(entry, prepared);
    this.notify();
  }

  cancelRequest(requestId: string) {
    const entry = this.entries.get(requestId);
    if (!entry) return false;
    if (this.canRevise(entry)) {
      this.settle(entry, 'cancelled');
      this.notify();
      return true;
    }
    // Allow cancelling an active hardware signing request only before broadcast
    // begins; abort the pending device transport first so no late signature escapes.
    if (
      entry.view.status === 'signing' &&
      entry.view.signerKind === 'hardware' &&
      entry.view.hardwareStage !== 'broadcasting'
    ) {
      this.settle(entry, 'cancelled');
      if (this === terminalSigningService) {
        cancelTerminalSigningHardware(requestId);
      }
      this.notify();
      return true;
    }
    return false;
  }

  onPerpsAccountChange() {
    // Perps selects accounts independently of the wallet preference. Invalidate
    // both not-yet-submitted FIFO work and any live Perps execution.
    ++this.walletEpoch;
    this.expireOrigin('rabby://terminal/perps', 'internal');
  }

  expireRequestsForOrigin(targetOrigin: string) {
    return this.expireOrigin(targetOrigin, 'external');
  }

  private expireOrigin(targetOrigin: string, scope: 'external' | 'internal') {
    let changed = false;
    for (const entry of this.entries.values()) {
      if (
        entry.view.scope === scope &&
        entry.view.origin === targetOrigin &&
        entry.view.settledAt === undefined
      ) {
        const wasSigning = entry.view.status === 'signing';
        this.settle(entry, wasSigning ? 'sealed' : 'expired', 'sessionChanged');
        if (wasSigning && this === terminalSigningService) {
          cancelTerminalSigningHardware(entry.view.requestId);
        }
        changed = true;
      }
    }
    if (changed) this.notify();
    return changed;
  }

  onSessionBoundary(
    nextSession: TerminalSigningSession,
    internalBinding = false
  ) {
    if (!internalBinding) ++this.walletEpoch;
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
    // Device cancellation may re-enter synchronously. Seal the old queue first.
    if (this === terminalSigningService) clearTerminalSigningVault();
    this.notify();
  }

  private viewOf(entry: Entry): TerminalSigningRequestView {
    return {
      ...snapshot(entry),
      executionMode: this.executorFor(entry) === dryRun ? 'dryRun' : 'live',
    };
  }

  listRequests() {
    this.checkTimeout();
    return Array.from(this.entries.values(), (entry) => this.viewOf(entry));
  }

  getRequest(requestId: string) {
    this.checkTimeout();
    const entry = this.entries.get(requestId);
    return entry && this.viewOf(entry);
  }
}

export const terminalSigningService = new TerminalSigningService();
