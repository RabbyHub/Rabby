import { z } from 'zod';
import type { TerminalDisplayPayload } from './displayPayloadStore';
import {
  getTerminalDisplayPayload,
  saveTerminalDisplayPayload,
} from './displayPayloadStore';
import { isSigningKind } from './registry';
import type { TerminalSigningKind } from './registry';
import type { TerminalSigningService } from './service';
import type { TerminalSigningRequestView } from './types';

export const TERMINAL_SIGNING_HISTORY_STORAGE_KEY =
  'terminal_signing_history_v1';
export const MAX_TERMINAL_SIGNING_HISTORY = 100;
export const MAX_PERSISTED_DISPLAY_PAYLOAD_CHARS = 65_536;

export interface TerminalHistoryStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const TERMINAL_OUTCOMES = [
  'signed',
  'rejected',
  'expired',
  'cancelled',
  'blocked',
  'unavailable',
  'sealed',
  'uncertain',
] as const;

const HARDWARE_ERROR_CODES = [
  'device_rejected',
  'ledger_locked',
  'ledger_blind_signing',
  'ledger_blind_signing_or_clear_signing',
  'ledger_firmware',
  'onekey_permission',
  'keystone_locked',
  'keystone_home_page',
  'keystone_mismatched_wallet',
  'keystone_password_error',
  'device_disconnected',
  'preparation_failed',
  'timeout',
  'unknown',
] as const;

const storedView = z.strictObject({
  batchStep: z
    .strictObject({
      batchId: z.string().min(1).max(64),
      index: z.int().nonnegative(),
      total: z.int().positive(),
      hash: z
        .string()
        .regex(/^0x[0-9a-f]{64}$/i)
        .optional(),
    })
    .refine((step) => step.index < step.total)
    .optional(),
  origin: z.string().min(1).max(256),
  scope: z.enum(['external', 'internal']),
  callerSurface: z.enum(['terminalWebsite', 'browserDapp']).optional(),
  operation: z.string().min(1).max(256),
  action: z.string().min(1).max(256).optional(),
  accountRef: z.string().min(1).max(256),
  chainId: z.int().positive(),
  signerKind: z.enum(['software', 'hardware']),
  summary: z.strictObject({
    title: z.string().min(1).max(256),
    description: z.string().max(2048).optional(),
  }),
  signingKind: z.custom<TerminalSigningKind>(isSigningKind).optional(),
  policyVersion: z.int().positive(),
  allowlistMatch: z.enum(['matched', 'unmatched', 'blocked', 'not_applicable']),
  actionLabel: z.string().min(1).max(256).optional(),
  requestId: z.string().min(1).max(128),
  stepId: z.string().min(1).max(128),
  status: z.enum(TERMINAL_OUTCOMES),
  revision: z.int().positive(),
  riskLevel: z.enum(['none', 'low', 'medium', 'high', 'critical']),
  policyDecision: z.enum(['eligible', 'review', 'deny', 'unavailable']),
  policyReasons: z.array(z.string().max(512)).max(64),
  activeApproval: z.undefined().optional(),
  aiReview: z.strictObject({
    status: z.enum(['placeholder', 'ready', 'unavailable']),
    summary: z.string().max(4096).optional(),
    redacted: z.literal(true),
  }),
  createdAt: z.number().finite().positive(),
  updatedAt: z.number().finite().positive(),
  settledAt: z.number().finite().positive(),
  outcomeReason: z
    .enum(['sessionChanged', 'dryRun', 'deviceRejected', 'unknownResult'])
    .optional(),
  executionMode: z.enum(['dryRun', 'live']).optional(),
  hardwareDevice: z
    .strictObject({
      keyringType: z.string().min(1).max(128),
      brandName: z.string().min(1).max(128).optional(),
    })
    .optional(),
  hardwareStage: z.undefined().optional(),
  hardwareErrorCode: z.enum(HARDWARE_ERROR_CODES).optional(),
  hardwareError: z.undefined().optional(),
  confirmBlockedReason: z
    .enum(['extraFeeProtection', 'securityEngine'])
    .optional(),
});
// Accept records written by the earlier plan preview without restoring any authority.
const settledViewSchema = z
  .preprocess((value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      !('planStep' in value) ||
      'batchStep' in value
    )
      return value;
    const { planStep, ...rest } = value;
    if (!planStep || typeof planStep !== 'object' || !('planId' in planStep))
      return value;
    const { planId, ...step } = planStep;
    return { ...rest, batchStep: { ...step, batchId: planId } };
  }, storedView)
  .transform((view) =>
    view.scope === 'external' && !view.callerSurface
      ? { ...view, callerSurface: 'browserDapp' as const }
      : view
  );

const displayPayloadSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('eth_signTypedData_v1'),
    typedDataJson: z.string(),
  }),
  z.strictObject({
    kind: z.literal('eth_signTypedData_v3'),
    typedDataJson: z.string(),
  }),
  z.strictObject({
    kind: z.literal('eth_signTypedData_v4'),
    typedDataJson: z.string(),
  }),
  z.strictObject({
    kind: z.literal('personal_sign'),
    message: z.string(),
  }),
  z.strictObject({
    kind: z.literal('eth_sendTransaction'),
    tx: z.strictObject({
      from: z.string(),
      to: z.string().optional(),
      value: z.string().optional(),
      data: z.string().optional(),
      nonce: z.string().optional(),
      gas: z.string().optional(),
      gasPrice: z.string().optional(),
      maxFeePerGas: z.string().optional(),
      maxPriorityFeePerGas: z.string().optional(),
    }),
  }),
]);

const historyRecordSchema = z.strictObject({
  view: settledViewSchema,
  displayPayload: displayPayloadSchema.optional(),
});

export interface TerminalSigningHistoryRecord {
  readonly view: TerminalSigningRequestView;
  readonly displayPayload?: TerminalDisplayPayload;
}

function sanitizeDisplayPayload(
  payload?: TerminalDisplayPayload
): TerminalDisplayPayload | undefined {
  if (!payload) return undefined;
  const parsed = displayPayloadSchema.safeParse(payload);
  if (!parsed.success) return undefined;
  try {
    if (
      JSON.stringify(parsed.data).length > MAX_PERSISTED_DISPLAY_PAYLOAD_CHARS
    ) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return parsed.data;
}

function normalizeRecord(
  view: TerminalSigningRequestView,
  displayPayload?: TerminalDisplayPayload
): TerminalSigningHistoryRecord | undefined {
  const { hardwareError: _rawError, ...safeView } = view;
  const description =
    safeView.summary.description && safeView.summary.description.length > 2048
      ? `${safeView.summary.description.slice(0, 2045)}...`
      : safeView.summary.description;
  const parsedView = settledViewSchema.safeParse({
    ...safeView,
    summary: {
      ...safeView.summary,
      ...(description !== undefined ? { description } : {}),
    },
    activeApproval: undefined,
  });
  if (!parsedView.success) return undefined;
  const safePayload = sanitizeDisplayPayload(displayPayload);
  return {
    view: parsedView.data as TerminalSigningRequestView,
    ...(safePayload ? { displayPayload: safePayload } : {}),
  };
}

function sortAndTrim(
  records: readonly TerminalSigningHistoryRecord[]
): TerminalSigningHistoryRecord[] {
  const deduped = new Map<string, TerminalSigningHistoryRecord>();
  for (const record of records) {
    deduped.set(record.view.requestId, record);
  }
  return Array.from(deduped.values())
    .sort((a, b) => {
      const aTime = a.view.settledAt ?? a.view.updatedAt;
      const bTime = b.view.settledAt ?? b.view.updatedAt;
      return bTime - aTime || b.view.createdAt - a.view.createdAt;
    })
    .slice(0, MAX_TERMINAL_SIGNING_HISTORY);
}

export async function loadTerminalSigningHistory(
  storage?: TerminalHistoryStorage
): Promise<TerminalSigningHistoryRecord[]> {
  try {
    const items = await (storage ?? chrome.storage.local).get(
      TERMINAL_SIGNING_HISTORY_STORAGE_KEY
    );
    const raw = items?.[TERMINAL_SIGNING_HISTORY_STORAGE_KEY];
    if (!Array.isArray(raw)) return [];
    const valid: TerminalSigningHistoryRecord[] = [];
    for (const item of raw) {
      const parsed = historyRecordSchema.safeParse(item);
      if (parsed.success) {
        valid.push({
          view: parsed.data.view as TerminalSigningRequestView,
          ...(parsed.data.displayPayload
            ? { displayPayload: parsed.data.displayPayload }
            : {}),
        });
      }
    }
    return sortAndTrim(valid);
  } catch {
    return [];
  }
}

export async function saveTerminalSigningHistory(
  records: readonly TerminalSigningHistoryRecord[],
  storage?: TerminalHistoryStorage
): Promise<void> {
  const trimmed = sortAndTrim(records);
  await (storage ?? chrome.storage.local).set({
    [TERMINAL_SIGNING_HISTORY_STORAGE_KEY]: trimmed,
  });
}

export interface HistoryPersistenceDeps {
  service: Pick<
    TerminalSigningService,
    'hydrateSettledHistory' | 'subscribeSettled'
  >;
  storage?: TerminalHistoryStorage;
  getDisplayPayload?: (requestId: string) => TerminalDisplayPayload | undefined;
  saveDisplayPayload?: (
    requestId: string,
    payload: TerminalDisplayPayload
  ) => void;
}

export async function attachTerminalSigningHistoryPersistence({
  service,
  storage,
  getDisplayPayload = getTerminalDisplayPayload,
  saveDisplayPayload = saveTerminalDisplayPayload,
}: HistoryPersistenceDeps) {
  let records = await loadTerminalSigningHistory(storage);
  for (const record of records) {
    if (record.displayPayload) {
      saveDisplayPayload(record.view.requestId, record.displayPayload);
    }
  }
  service.hydrateSettledHistory(records.map((record) => record.view));

  let writeChain = Promise.resolve();
  let disposed = false;

  const unsubscribe = service.subscribeSettled((view) => {
    if (disposed) return;
    const record = normalizeRecord(view, getDisplayPayload(view.requestId));
    if (!record) return;
    records = sortAndTrim([record, ...records]);
    const snapshot = [...records];
    writeChain = writeChain
      .then(() => saveTerminalSigningHistory(snapshot, storage))
      .catch(() => undefined);
  });

  return {
    hydratedCount: records.length,
    flush: () => writeChain,
    dispose: () => {
      disposed = true;
      unsubscribe();
    },
  };
}
