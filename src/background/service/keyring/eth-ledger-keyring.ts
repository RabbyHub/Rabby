import {
  recoverPersonalSignature,
  recoverTypedSignature,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';
import {
  toChecksumAddress,
  addHexPrefix,
  stripHexPrefix,
  bytesToHex,
} from '@ethereumjs/util';
import { RLP, utils } from '@ethereumjs/rlp';
import {
  CloseAppCommand,
  DeviceActionStatus,
  DeviceSessionStateType,
  DeviceStatus,
  DeviceManagementKitBuilder,
  GetAppAndVersionCommand,
  OpenAppDeviceAction,
  UserInteractionRequired,
  isSuccessCommandResult,
} from '@ledgerhq/device-management-kit';

import type {
  DeviceManagementKit,
  DeviceSessionState,
  DeviceSessionId,
  ExecuteDeviceActionReturnType,
} from '@ledgerhq/device-management-kit';
import {
  webHidIdentifier,
  webHidTransportFactory,
} from '@ledgerhq/device-transport-kit-web-hid';
import { SignerEthBuilder } from '@ledgerhq/device-signer-kit-ethereum';
import {
  ClearSignContextType,
  ContextModuleBuilder,
  ContextModuleChainID,
} from '@ledgerhq/context-module';

import type {
  Signature,
  SignerEth,
} from '@ledgerhq/device-signer-kit-ethereum';
import type {
  BlindSigningReportParams,
  BlindSigningReporter,
  ContextModule,
} from '@ledgerhq/context-module';
import {
  firstValueFrom,
  filter,
  map,
  merge,
  skip,
  Subject,
  take,
  tap,
} from 'rxjs';
import { is1559Tx } from '@/utils/transaction';
import {
  TransactionFactory,
  FeeMarketEIP1559Transaction,
} from '@ethereumjs/tx';
import { isSameAddress } from '@/background/utils';
import { LedgerHDPathType } from './helper';
import type {
  HardwareSigningMetadata,
  SigningAttempt,
  SigningStage,
} from './signing-diagnostics';
import { registerSigningDiagnosticsProvider } from './signing-diagnostics';

const type = 'Ledger Hardware';

import HDPathType = LedgerHDPathType;
import Browser from 'webextension-polyfill';
import {
  LedgerAction,
  OffscreenCommunicationTarget,
} from '@/constant/offscreen-communication';
import { isPrivilegedOffscreenSender } from '@/utils/offscreenMessageSecurity';
import { isManifestV3 } from '@/utils/env';
import {
  LEDGER_BLIND_SIGNING_DISABLED_ERROR,
  LEDGER_CLEAR_SIGNING_OFF_HINT,
} from '@/constant/ledger';
import preferenceService from '../preference';
import * as Sentry from '@sentry/browser';

const HD_PATH_BASE = {
  [HDPathType.BIP44]: "m/44'/60'/0'/0",
  [HDPathType.Legacy]: "m/44'/60'/0'",
  [HDPathType.LedgerLive]: "m/44'/60'/0'/0/0",
};

const HD_PATH_TYPE = {
  [HD_PATH_BASE['Legacy']]: HDPathType.Legacy,
  [HD_PATH_BASE['BIP44']]: HDPathType.BIP44,
  [HD_PATH_BASE['LedgerLive']]: HDPathType.LedgerLive,
};

const ETH_APP_NAME = 'Ethereum';
const LEDGER_BUSY_RECHECK_TIMEOUT = 10000;
const LEDGER_CLEAR_SIGNING_NETWORK_TIMEOUT = 5000;
const LEDGER_APP_CONFIGURATION_TIMEOUT = 3000;
// Ethereum app GET_APP_CONFIGURATION (CLA 0xe0, INS 0x06, no data). Bit 0 of
// the first response byte is the app's Blind signing setting.
const GET_ETH_APP_CONFIGURATION_APDU = Uint8Array.from([
  0xe0, 0x06, 0x00, 0x00, 0x00,
]);
const LEDGER_ERROR_KEYS = [
  '_tag',
  'name',
  'message',
  'statusCode',
  'statusText',
  'errorCode',
  'reason',
  'code',
  'originalError',
  'cause',
];

let dmk: DeviceManagementKit | null = null;
let sessionId: DeviceSessionId | null = null;
let ethSigner: SignerEth | null = null;
let makeAppPromise: Promise<void> | null = null;
let sessionReleaseTimer: ReturnType<typeof setTimeout> | null = null;
let activeLedgerOperationCount = 0;
let lastLedgerOperationEndedAt = 0;
const ledgerSessionClosed$ = new Subject<void>();

type LedgerActionDiagnostics = {
  steps: string[];
  slowest_gap_bucket: 'lt_100ms' | '100ms_1s' | 'gte_1s';
  overlapping_attempt: boolean;
  session_reused: boolean;
  clear_signing_context_errors?: number;
  clear_signing_type?: string;
  last_required_user_interaction?: string;
};

type LedgerAttemptState = LedgerActionDiagnostics & {
  lastStepAt: number;
  slowestGapMs: number;
  setStage?: (stage: SigningStage) => void;
};

const ledgerActionDiagnostics = new WeakMap<object, LedgerActionDiagnostics>();
const ledgerAttemptByError = new WeakMap<object, LedgerAttemptState>();
const ledgerAttemptBySigningAttempt = new WeakMap<object, LedgerAttemptState>();

const gapBucket = (
  durationMs: number
): LedgerActionDiagnostics['slowest_gap_bucket'] =>
  durationMs < 100 ? 'lt_100ms' : durationMs < 1000 ? '100ms_1s' : 'gte_1s';

const attachLedgerActionDiagnostics = (
  error: unknown,
  diagnostics: LedgerActionDiagnostics
) => {
  if (error && typeof error === 'object') {
    ledgerActionDiagnostics.set(error, diagnostics);
  }
};

const findLedgerActionDiagnostics = (error: unknown, depth = 0) => {
  if (!error || depth > 3 || typeof error !== 'object') return undefined;
  return (
    ledgerActionDiagnostics.get(error) ??
    findLedgerActionDiagnostics((error as { cause?: unknown }).cause, depth + 1)
  );
};

const cancelScheduledLedgerSessionRelease = () => {
  if (sessionReleaseTimer !== null) {
    clearTimeout(sessionReleaseTimer);
    sessionReleaseTimer = null;
  }
};

const cleanUpLedgerSession = async () => {
  cancelScheduledLedgerSessionRelease();
  const currentSessionId = sessionId;
  ledgerSessionClosed$.next();
  ethSigner = null;
  sessionId = null;

  if (currentSessionId && dmk) {
    await dmk.disconnect({ sessionId: currentSessionId }).catch(() => {
      // The device may already be gone or closed by the OS app command.
    });
  }
};

const releaseLedgerSessionWhenIdle = () => {
  cancelScheduledLedgerSessionRelease();
  if (!sessionId || activeLedgerOperationCount > 0) {
    return;
  }

  // Promise continuations can reuse this session, but an idle Rabby must not
  // keep polling a Ledger that another browser may be using.
  sessionReleaseTimer = setTimeout(() => {
    sessionReleaseTimer = null;
    void cleanUpLedgerSession();
  }, 0);
};

const beginLedgerOperation = () => {
  cancelScheduledLedgerSessionRelease();
  activeLedgerOperationCount += 1;
};

const endLedgerOperation = () => {
  activeLedgerOperationCount -= 1;
  lastLedgerOperationEndedAt = Date.now();
  releaseLedgerSessionWhenIdle();
};

// A Ledger re-enumerates by itself when its app exits, so how soon the device
// comes back after a disconnect tells an app exit apart from an unplug. The
// DMK can fail the operation on its own disconnect event just before the
// offscreen relay lands, hence the grace period after the last operation.
const LEDGER_RECONNECT_WINDOW = 10_000;
const LEDGER_DISCONNECT_GRACE = 2_000;
let pendingLedgerDisconnect: {
  at: number;
  productId?: number;
  timer: ReturnType<typeof setTimeout>;
} | null = null;

const reportLedgerReconnect = (
  productId: number | undefined,
  reconnectMs: number | null
) => {
  Sentry.captureMessage('ledger disconnected during operation', {
    level: 'warning',
    tags: {
      wallet_provider: 'ledger',
      ledger_reconnect:
        reconnectMs === null ? 'none' : reconnectMs < 2000 ? 'lt_2s' : '2s_10s',
    },
    extra: { reconnectMs, productId: productId?.toString(16) },
  });
};

const onLedgerDeviceDisconnect = (productId?: number) => {
  const hitOperation =
    activeLedgerOperationCount > 0 ||
    Date.now() - lastLedgerOperationEndedAt < LEDGER_DISCONNECT_GRACE;
  if (hitOperation && !pendingLedgerDisconnect) {
    pendingLedgerDisconnect = {
      at: Date.now(),
      productId,
      timer: setTimeout(() => {
        pendingLedgerDisconnect = null;
        reportLedgerReconnect(productId, null);
      }, LEDGER_RECONNECT_WINDOW),
    };
  }
  void cleanUpLedgerSession();
};

const onLedgerDeviceConnect = () => {
  if (!pendingLedgerDisconnect) return;
  const { at, productId, timer } = pendingLedgerDisconnect;
  clearTimeout(timer);
  pendingLedgerDisconnect = null;
  reportLedgerReconnect(productId, Date.now() - at);
};

if (isManifestV3) {
  Browser.runtime.onMessage.addListener((request, sender) => {
    if (!isPrivilegedOffscreenSender(sender)) return;
    if (request.target !== OffscreenCommunicationTarget.extension) return;
    if (request.event === LedgerAction.ledgerDeviceDisconnect) {
      onLedgerDeviceDisconnect(request.productId);
    } else if (request.event === LedgerAction.ledgerDeviceConnect) {
      onLedgerDeviceConnect();
    }
  });
}

// Clear signing disabled: no contexts, so the device falls back to its default flow.
const disabledClearSigningError = new Error('Ledger clear signing disabled');
const disabledContextModule: ContextModule = {
  getContexts: async () => [],
  getFieldContext: async () => ({
    type: ClearSignContextType.ERROR,
    error: disabledClearSigningError,
  }),
  getTypedDataFilters: async () => ({
    type: 'error',
    error: disabledClearSigningError,
  }),
  report: async () => {},
};

const getEthContextModule = (
  onBlindSigningReport?: (params: BlindSigningReportParams) => void
) =>
  new ContextModuleBuilder({
    networkTimeoutMs: LEDGER_CLEAR_SIGNING_NETWORK_TIMEOUT,
  })
    .setChain(ContextModuleChainID.Ethereum)
    .setBlindSigningReporter({
      report: async (params) => {
        onBlindSigningReport?.(params);
        return undefined;
      },
    } as unknown as BlindSigningReporter)
    .build();

const stringifyLedgerErrorValue = (value: unknown, key?: string): string => {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') {
    return key?.toLowerCase().includes('code')
      ? `0x${value.toString(16)}`
      : String(value);
  }
  if (typeof value === 'boolean') return String(value);
  if (value instanceof Error) return value.message || value.name;
  if (Array.isArray(value)) {
    return value
      .map((item) => stringifyLedgerErrorValue(item))
      .filter(Boolean)
      .join(' ');
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const parts = LEDGER_ERROR_KEYS.map((item) =>
      stringifyLedgerErrorValue(record[item], item)
    ).filter(Boolean);
    if (parts.length) return [...new Set(parts)].join(' ');
    const message = String(value);
    if (message && message !== '[object Object]') return message;
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return String(value);
};

const isLedgerConnectionOpeningError = (value: unknown) =>
  /connectionopeningerror/iu.test(stringifyLedgerErrorValue(value));

const isLedgerSignatureResponseCorrupted = (value: unknown) => {
  const message = stringifyLedgerErrorValue(value);
  return (
    /invalidstatusworderror/iu.test(message) &&
    /\b[vrs] is missing\b/iu.test(message)
  );
};

const normalizeLedgerStatusWord = (value: unknown) => {
  const normalized =
    typeof value === 'number'
      ? value.toString(16)
      : typeof value === 'string'
        ? value.replace(/^0x/iu, '').toLowerCase()
        : '';
  return /^[0-9a-f]{1,4}$/u.test(normalized) ? normalized : '';
};

const LEDGER_STATUS_REASONS: Record<string, string> = {
  '5515': 'device_locked',
  '6982': 'security_status_not_satisfied',
  '6985': 'condition_not_satisfied',
  '6a80': 'invalid_data',
  '6a84': 'insufficient_memory',
  '6b00': 'invalid_parameter',
  '6d00': 'invalid_instruction',
  '6e00': 'invalid_class',
  '6f00': 'technical_problem',
};

const LEDGER_ERROR_TAGS = new Set([
  'EthAppCommandError',
  'GlobalCommandError',
  'InvalidStatusWordError',
  'InvalidResponseFormatError',
  'UnknownDeviceExchangeError',
  'RefusedByUserDAError',
  'DeviceLockedError',
  'DeviceBusyError',
  'UnknownDAError',
  'DeviceNotOnboardedError',
  'WebHidSendReportError',
  'DeviceDisconnectedWhileSendingError',
  'DisconnectedDeviceDuringOperation',
  'ConnectionOpeningError',
  'ActionRefusedError',
  'DeviceInternalError',
]);

const getLedgerStatusWord = (err: unknown) => {
  const value = err as any;
  const code = normalizeLedgerStatusWord(
    value?.statusCode ??
      value?.errorCode ??
      value?.originalError?.statusCode ??
      value?.originalError?.errorCode
  );

  if (code) return code;
  return value?._tag === 'RefusedByUserDAError' ? '6985' : '';
};

const getLedgerStatusWordFromMessage = (err: unknown) => {
  const message = (err as { message?: unknown })?.message;
  return typeof message === 'string' &&
    /Ledger: Device is locked 0x5515/iu.test(message)
    ? '5515'
    : '';
};

const getLedgerErrorTag = (err: unknown) => {
  if (!err || typeof err !== 'object') return '';
  const value = err as { _tag?: unknown; name?: unknown };
  const tag = value._tag ?? value.name;
  return typeof tag === 'string' && LEDGER_ERROR_TAGS.has(tag) ? tag : '';
};

const findLedgerErrorTag = (err: unknown, depth = 0): string => {
  if (!err || depth > 6 || typeof err !== 'object') return '';
  return (
    getLedgerErrorTag(err) ||
    findLedgerErrorTag((err as { cause?: unknown }).cause, depth + 1) ||
    findLedgerErrorTag(
      (err as { originalError?: unknown }).originalError,
      depth + 1
    )
  );
};

const findLedgerStatusWord = (err: unknown, depth = 0): string => {
  if (!err || depth > 6) return '';
  return (
    getLedgerStatusWord(err) ||
    getLedgerStatusWordFromMessage(err) ||
    findLedgerStatusWord((err as { cause?: unknown }).cause, depth + 1)
  );
};

const isLedgerUserCancellation = (err: unknown, depth = 0): boolean => {
  if (!err || depth > 6 || typeof err !== 'object') return false;
  return (
    (err as { _tag?: unknown })._tag === 'RefusedByUserDAError' ||
    isLedgerUserCancellation((err as { cause?: unknown }).cause, depth + 1)
  );
};

const findLedgerMessageReason = (err: unknown, depth = 0): string => {
  if (!err || depth > 6 || typeof err !== 'object') return '';
  const message = (err as { message?: unknown }).message;
  if (typeof message === 'string') {
    if (
      /Ledger: (?:Device disconnected|No connected Ledger device found)|DeviceDisconnectedWhileSendingError|DisconnectedDeviceDuringOperation/iu.test(
        message
      )
    ) {
      return 'device_disconnected';
    }
    if (/Ledger: Device is locked 0x5515/iu.test(message)) {
      return 'device_locked';
    }
    if (/Ledger: Device busy/iu.test(message)) {
      return 'device_busy';
    }
    if (/ConnectionOpeningError/iu.test(message)) {
      return 'connection_opening';
    }
    if (/InvalidStatusWordError/iu.test(message)) {
      return 'invalid_status_word';
    }
  }
  return findLedgerMessageReason((err as { cause?: unknown }).cause, depth + 1);
};

const getLedgerErrorReason = (err: unknown, statusWord: string) =>
  isLedgerUserCancellation(err)
    ? 'user_rejected'
    : LEDGER_STATUS_REASONS[statusWord] || findLedgerMessageReason(err);

export const getLedgerErrorMessage = (err: unknown, fallback: string) =>
  [stringifyLedgerErrorValue(err) || fallback, findLedgerStatusWord(err)]
    .filter(Boolean)
    .reduce((message, statusWord) => {
      const normalizedStatus = `0x${statusWord}`;
      return message.toLowerCase().includes(normalizedStatus)
        ? message
        : `${message} ${normalizedStatus}`;
    });

const toLedgerError = (err: unknown, fallback: string) =>
  Object.assign(new Error(getLedgerErrorMessage(err, fallback)), {
    cause: err,
  });

// Blind signing setting read after a 0x6a80, keyed by the error it explains.
const ledgerBlindSigningEnabledByError = new WeakMap<object, boolean>();

const findLedgerBlindSigningEnabled = (
  err: unknown,
  depth = 0
): boolean | undefined => {
  if (!err || depth > 6 || typeof err !== 'object') return undefined;
  return (
    ledgerBlindSigningEnabledByError.get(err) ??
    findLedgerBlindSigningEnabled((err as { cause?: unknown }).cause, depth + 1)
  );
};

// The Ethereum app answers 0x6a80 both for a transaction it cannot parse and
// for calldata it cannot clear-sign while Blind signing is off. Only the app's
// own configuration tells them apart; undefined when it cannot be read.
const readEthAppBlindSigningEnabled = async (): Promise<
  boolean | undefined
> => {
  const currentSessionId = sessionId;
  if (!dmk || !currentSessionId) return undefined;
  beginLedgerOperation();
  try {
    const { statusCode, data } = await dmk.sendApdu({
      sessionId: currentSessionId,
      apdu: GET_ETH_APP_CONFIGURATION_APDU,
      abortTimeout: LEDGER_APP_CONFIGURATION_TIMEOUT,
    });
    if (statusCode[0] !== 0x90 || statusCode[1] !== 0x00 || !data.length) {
      return undefined;
    }
    return (data[0] & 0x01) === 0x01;
  } catch {
    return undefined;
  } finally {
    endLedgerOperation();
  }
};

const getBlindSigningDisabledMessage = () => {
  const clearSigningHint = preferenceService.getIsLedgerClearSigningEnabled()
    ? ''
    : `, ${LEDGER_CLEAR_SIGNING_OFF_HINT}`;
  return `${LEDGER_BLIND_SIGNING_DISABLED_ERROR}. Turn on Blind signing on your Ledger (Ethereum app > Settings)${clearSigningHint}, then try again. 0x6a80`;
};

const toLedgerSigningError = async (err: unknown, fallback: string) => {
  if (findLedgerStatusWord(err) !== '6a80') {
    return toLedgerError(err, fallback);
  }
  const blindSigningEnabled = await readEthAppBlindSigningEnabled();
  const error =
    blindSigningEnabled === false
      ? Object.assign(new Error(getBlindSigningDisabledMessage()), {
          cause: err,
        })
      : toLedgerError(err, fallback);
  if (blindSigningEnabled !== undefined) {
    ledgerBlindSigningEnabledByError.set(error, blindSigningEnabled);
  }
  return error;
};

const delay = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const getDmk = () => {
  if (!dmk) {
    dmk = new DeviceManagementKitBuilder()
      .addTransport(webHidTransportFactory)
      .build();
  }

  return dmk;
};

const runDeviceAction = async <Output>(
  action: ExecuteDeviceActionReturnType<Output, any, any>,
  attempt?: LedgerAttemptState
): Promise<Output> => {
  const startedAt = Date.now();
  const trace = attempt ?? {
    steps: [],
    slowest_gap_bucket: 'lt_100ms' as const,
    overlapping_attempt: activeLedgerOperationCount > 0,
    session_reused: sessionId !== null,
    lastStepAt: startedAt,
    slowestGapMs: 0,
  };
  beginLedgerOperation();
  let previousStep: unknown;
  const cancelAction = () => {
    try {
      action.cancel();
    } catch {
      // Preserve the error that caused the cancellation.
    }
  };

  try {
    const observable = merge(
      action.observable,
      ledgerSessionClosed$.pipe(
        map(() => {
          throw new Error('Ledger: Device disconnected');
        })
      )
    );

    return await firstValueFrom(
      observable.pipe(
        tap((state) => {
          try {
            const intermediateValue =
              'intermediateValue' in state
                ? state.intermediateValue
                : undefined;
            const step = intermediateValue?.step;
            if (intermediateValue?.requiredUserInteraction) {
              trace.last_required_user_interaction = String(
                intermediateValue.requiredUserInteraction
              ).slice(0, 64);
            }
            if (step && step !== previousStep) {
              const now = Date.now();
              trace.slowestGapMs = Math.max(
                trace.slowestGapMs,
                now - trace.lastStepAt
              );
              trace.lastStepAt = now;
              if (trace.steps.length < 16) {
                trace.steps.push(String(step).slice(0, 64));
              }
              console.debug('[Ledger DMK][stage]', {
                step,
                timestamp: Date.now(),
              });
              previousStep = step;
            }
          } catch {
            // Optional diagnostics must never affect the device action.
          }
        }),
        filter((state) => {
          if (
            state.status === DeviceActionStatus.Pending &&
            state.intermediateValue?.requiredUserInteraction ===
              UserInteractionRequired.UnlockDevice
          ) {
            throw new Error('Ledger: Device is locked 0x5515');
          }

          return (
            state.status === DeviceActionStatus.Completed ||
            state.status === DeviceActionStatus.Error ||
            state.status === DeviceActionStatus.Stopped
          );
        }),
        take(1),
        map((state) => {
          switch (state.status) {
            case DeviceActionStatus.Completed:
              return state.output;
            case DeviceActionStatus.Error:
              throw toLedgerError(
                state.error,
                'Ledger: Unknown device action error'
              );
            case DeviceActionStatus.Stopped:
              throw new Error('Ledger: Operation stopped');
            default:
              throw new Error('Ledger: Unexpected device action state');
          }
        })
      )
    );
  } catch (e: any) {
    trace.slowestGapMs = Math.max(
      trace.slowestGapMs,
      Date.now() - trace.lastStepAt
    );
    trace.slowest_gap_bucket = gapBucket(trace.slowestGapMs);
    const diagnostics = {
      steps: trace.steps,
      slowest_gap_bucket: trace.slowest_gap_bucket,
      overlapping_attempt: trace.overlapping_attempt,
      session_reused: trace.session_reused,
    };
    attachLedgerActionDiagnostics(e, diagnostics);
    cancelAction();
    if (isLedgerSignatureResponseCorrupted(e)) {
      await cleanUpLedgerSession();
      const replacement = Object.assign(
        new Error(
          'Ledger: Device communication was interrupted. Close other apps using Ledger and try again.'
        ),
        { cause: e }
      );
      attachLedgerActionDiagnostics(replacement, diagnostics);
      throw replacement;
    }
    throw e;
  } finally {
    endLedgerOperation();
  }
};

const toLegacySignaturePayload = (signature: Signature) => {
  const v = signature.v.toString(16).padStart(2, '0');

  return {
    r: stripHexPrefix(signature.r),
    s: stripHexPrefix(signature.s),
    v,
  };
};

const toSignatureHex = (signature: Signature) => {
  const payload = toLegacySignaturePayload(signature);

  return `0x${payload.r}${payload.s}${payload.v}`;
};

interface Account {
  address: string;
  balance: number | null;
  index: number;
}

interface AccountDetail {
  hdPath: string;
  hdPathBasePublicKey?: string;
  hdPathType?: HDPathType;
}

class LedgerBridgeKeyring {
  accountDetails: Record<string, AccountDetail>;
  static type = type;
  type = type;
  page: number;
  perPage: number;
  unlockedAccount: number;
  paths: Record<string, number>;
  hdPath: any;
  accounts: any;
  hasHIDPermission: null | boolean;
  usedHDPathTypeList: Record<string, HDPathType> = {};
  // Keyed by what the call derives: callers compare the resolved address with
  // an account, so a call must never receive another path's address.
  private unlockPromises = new Map<string, Promise<string>>();
  private hardwareSigningMetadata: HardwareSigningMetadata = {};
  signingDiagnosticsProvider = 'ledger';
  private activeSigningAttempts = new Set<LedgerAttemptState>();

  constructor(opts = {}) {
    this.accountDetails = {};
    this.page = 0;
    this.perPage = 5;
    this.unlockedAccount = 0;
    this.paths = {};
    this.hasHIDPermission = null;
    this.usedHDPathTypeList = {};
    this.deserialize(opts);
  }

  serialize() {
    return Promise.resolve({
      hdPath: this.hdPath,
      accounts: this.accounts,
      accountDetails: this.accountDetails,
      hasHIDPermission: this.hasHIDPermission,
      usedHDPathTypeList: this.usedHDPathTypeList,
    });
  }

  deserialize(opts: any = {}) {
    this.hdPath = opts.hdPath || HD_PATH_BASE['Legacy'];
    this.accounts = opts.accounts || [];
    this.accountDetails = opts.accountDetails || {};
    if (opts.hasHIDPermission !== undefined) {
      this.hasHIDPermission = opts.hasHIDPermission;
    }

    if (!opts.accountDetails) {
      this._migrateAccountDetails(opts);
    }

    if (opts.usedHDPathTypeList) {
      this.usedHDPathTypeList = opts.usedHDPathTypeList;
    }

    // Remove accounts that don't have corresponding account details
    this.accounts = this.accounts.filter((account) =>
      Object.keys(this.accountDetails).includes(toChecksumAddress(account))
    );

    return Promise.resolve();
  }

  _migrateAccountDetails(opts) {
    if (opts.accountIndexes) {
      for (const account of Object.keys(opts.accountIndexes)) {
        this.accountDetails[account] = {
          hdPath: this._getPathForIndex(opts.accountIndexes[account]),
        };
      }
    }
  }

  isUnlocked() {
    return !!ethSigner && !!sessionId;
  }

  setAccountToUnlock(index) {
    this.unlockedAccount = parseInt(index, 10);
  }

  setHdPath(hdPath) {
    this.hdPath = hdPath;
  }

  private async getCurrentSessionState() {
    if (!sessionId || !dmk) {
      return null;
    }

    try {
      return await firstValueFrom(
        dmk.getDeviceSessionState({ sessionId }).pipe(take(1))
      );
    } catch {
      await this.cleanUp();
      return null;
    }
  }

  private buildSigner(attempt?: LedgerAttemptState) {
    if (!dmk || !sessionId) {
      return;
    }
    // The Clear Signing network deadline is scoped to this Context Module.
    ethSigner = new SignerEthBuilder({
      dmk,
      sessionId,
    })
      .withContextModule(
        preferenceService.getIsLedgerClearSigningEnabled()
          ? getEthContextModule((params) => {
              if (
                !attempt ||
                this.activeSigningAttempts.size !== 1 ||
                !params.ethContext
              )
                return;
              attempt.clear_signing_context_errors = Math.max(
                0,
                Math.min(99, Math.trunc(params.ethContext.partialContextErrors))
              );
              attempt.clear_signing_type = String(
                params.ethContext.clearSigningType
              ).slice(0, 32);
            })
          : disabledContextModule
      )
      .build();
    return ethSigner;
  }

  private async hasActiveSession() {
    const state = await this.getCurrentSessionState();

    if (!state) {
      return false;
    }

    if (state.deviceStatus === DeviceStatus.NOT_CONNECTED) {
      await this.cleanUp();
      return false;
    }

    if (!ethSigner) {
      this.buildSigner();
    }

    return !!ethSigner;
  }

  async makeApp() {
    cancelScheduledLedgerSessionRelease();

    if (await this.hasActiveSession()) {
      return;
    }

    if (makeAppPromise) {
      await makeAppPromise;
      return;
    }

    makeAppPromise = (async () => {
      if (await this.hasActiveSession()) {
        return;
      }

      const kit = getDmk();
      const devices = await firstValueFrom(
        merge(
          kit.listenToAvailableDevices({ transport: webHidIdentifier }).pipe(
            // WebHID first emits its cached list, then the result of getDevices().
            // Only the refreshed list can prove that no authorized device exists.
            skip(1),
            take(1)
          ),
          ledgerSessionClosed$.pipe(
            map(() => {
              throw new Error('Ledger: Device disconnected');
            })
          )
        ).pipe(take(1))
      );

      if (devices.length === 0) {
        throw new Error('Ledger: No connected Ledger device found');
      }

      if (devices.length > 1) {
        throw new Error('Ledger: Multiple Ledger devices detected');
      }

      let nextSessionId: DeviceSessionId;
      try {
        nextSessionId = await kit.connect({
          device: devices[0],
          sessionRefresherOptions: {
            isRefresherDisabled: false,
          },
        });
      } catch (e) {
        // DMK rejects with a plain object that can lack a message, such as
        // ConnectionOpeningError. Callers and the UI read e.message.
        throw toLedgerError(e, 'Ledger: Unable to connect to the device');
      }
      sessionId = nextSessionId;
      this.buildSigner();
      await this.ensureDeviceReady();
    })();

    try {
      await makeAppPromise;
    } finally {
      makeAppPromise = null;
    }
  }

  private async ensureDeviceReady() {
    const state = await this.getCurrentSessionState();
    console.log('Ledger: Current device state ensureDeviceReady', state);

    if (!state) {
      throw new Error('Ledger: Device disconnected');
    }

    this.hardwareSigningMetadata = {
      device_model: state.deviceName || String(state.deviceModelId),
      firmware_version:
        'firmwareVersion' in state ? state.firmwareVersion?.os : undefined,
      app_name: 'currentApp' in state ? state.currentApp?.name : undefined,
      app_version:
        'currentApp' in state ? state.currentApp?.version : undefined,
    };

    if (state.deviceStatus === DeviceStatus.CONNECTED) {
      return state;
    }

    if (state.deviceStatus === DeviceStatus.BUSY) {
      await delay(LEDGER_BUSY_RECHECK_TIMEOUT);
      const nextState = await this.getCurrentSessionState();
      if (nextState?.deviceStatus !== DeviceStatus.BUSY) {
        if (!nextState) {
          throw new Error('Ledger: Device disconnected');
        }
        return this.assertDeviceReady(nextState);
      }
      throw new Error('Ledger: Device busy');
    }

    return this.assertDeviceReady(state);
  }

  getHardwareSigningMetadata() {
    return this.hardwareSigningMetadata;
  }

  beginSigningAttempt(
    _operation?: string,
    _signingAddress?: string,
    signingAttempt?: SigningAttempt
  ) {
    const startedAt = Date.now();
    const attempt: LedgerAttemptState = {
      steps: [],
      slowest_gap_bucket: 'lt_100ms',
      overlapping_attempt: activeLedgerOperationCount > 0,
      session_reused: sessionId !== null,
      lastStepAt: startedAt,
      slowestGapMs: 0,
      setStage: signingAttempt?.setStage,
    };
    this.activeSigningAttempts.add(attempt);
    if (signingAttempt) {
      ledgerAttemptBySigningAttempt.set(signingAttempt, attempt);
    }
    return attempt;
  }

  endSigningAttempt(attempt: unknown, error?: unknown) {
    if (error && typeof error === 'object') {
      ledgerAttemptByError.set(error, attempt as LedgerAttemptState);
    }
    this.activeSigningAttempts.delete(attempt as LedgerAttemptState);
  }

  getLedgerSigningDiagnostics(error: unknown, attempt?: SigningAttempt) {
    const statusWord = findLedgerStatusWord(error);
    const providerErrorTag = findLedgerErrorTag(error);
    const blindSigningEnabled = findLedgerBlindSigningEnabled(error);
    const providerReason =
      blindSigningEnabled === false
        ? 'blind_signing_disabled'
        : getLedgerErrorReason(error, statusWord);
    const blindSigningMetadata =
      blindSigningEnabled === undefined
        ? {}
        : { blind_signing_enabled: blindSigningEnabled };
    const trace =
      (attempt ? ledgerAttemptBySigningAttempt.get(attempt) : undefined) ??
      (error && typeof error === 'object'
        ? ledgerAttemptByError.get(error)
        : undefined) ??
      findLedgerActionDiagnostics(error);
    return {
      wallet_provider: 'ledger',
      transport: 'webhid',
      error_category:
        statusWord === '6985' && isLedgerUserCancellation(error)
          ? 'user_cancelled'
          : statusWord === '5515' || providerReason === 'device_locked'
            ? 'device_locked'
            : providerReason === 'device_disconnected'
              ? 'disconnected'
              : 'unknown',
      ...(statusWord ? { provider_code: `0x${statusWord}` } : {}),
      ...(providerErrorTag ? { provider_error_tag: providerErrorTag } : {}),
      ...(providerReason ? { provider_reason: providerReason } : {}),
      ...(trace
        ? {
            provider_stage: trace.steps[trace.steps.length - 1],
            provider_metadata: {
              ...this.hardwareSigningMetadata,
              ...(statusWord ? { status_word: `0x${statusWord}` } : {}),
              device_action_steps: trace.steps.join('>'),
              slowest_gap_bucket: trace.slowest_gap_bucket,
              overlapping_attempt: trace.overlapping_attempt,
              session_reused: trace.session_reused,
              ...(trace.clear_signing_context_errors !== undefined
                ? {
                    clear_signing_context_errors:
                      trace.clear_signing_context_errors,
                  }
                : {}),
              ...(trace.clear_signing_type
                ? { clear_signing_type: trace.clear_signing_type }
                : {}),
              ...(trace.last_required_user_interaction
                ? {
                    last_required_user_interaction:
                      trace.last_required_user_interaction,
                  }
                : {}),
              used_fallback: trace.steps.includes(
                'signer.eth.steps.blindSignTransactionFallback'
              ),
              ...blindSigningMetadata,
            },
          }
        : {
            provider_metadata: {
              ...this.hardwareSigningMetadata,
              ...blindSigningMetadata,
            },
          }),
    };
  }

  private assertDeviceReady(state: DeviceSessionState) {
    switch (state.deviceStatus) {
      case DeviceStatus.CONNECTED:
        return state;
      case DeviceStatus.LOCKED:
        throw new Error('Ledger: Device is locked 0x5515');
      case DeviceStatus.NOT_CONNECTED:
        throw new Error('Ledger: Device disconnected');
      case DeviceStatus.BUSY:
        throw new Error('Ledger: Device busy');
      default:
        throw new Error('Ledger: Unexpected device state');
    }
  }

  private async ensureEthApp(
    recoverConnectionOpening = true,
    attempt?: LedgerAttemptState
  ): Promise<void> {
    attempt?.setStage?.('connect');
    beginLedgerOperation();
    try {
      await this.makeApp();
      const state = await this.ensureDeviceReady();
      console.log('Ledger: Current device state', state);

      if (
        state.sessionStateType !== DeviceSessionStateType.Connected &&
        state.currentApp.name === ETH_APP_NAME
      ) {
        return;
      }

      try {
        await runDeviceAction(
          getDmk().executeDeviceAction({
            sessionId: sessionId!,
            deviceAction: new OpenAppDeviceAction({
              input: {
                appName: ETH_APP_NAME,
              },
            }),
          }),
          attempt
        );
      } catch (e) {
        if (!recoverConnectionOpening || !isLedgerConnectionOpeningError(e)) {
          if (!recoverConnectionOpening && isLedgerConnectionOpeningError(e)) {
            if (typeof e === 'object' && e !== null) {
              (
                e as {
                  ledgerConnectionRecoveryAttempted?: boolean;
                }
              ).ledgerConnectionRecoveryAttempted = true;
            }
          }
          throw e;
        }

        await this.cleanUp();
        await this.ensureEthApp(false, attempt);
      }
    } finally {
      endLedgerOperation();
    }
  }

  async cleanUp() {
    await cleanUpLedgerSession();
  }

  async unlock(
    hdPath?,
    force?: boolean,
    retryConnectionOpening = true,
    attempt?: LedgerAttemptState
  ): Promise<string> {
    const key = this.getUnlockKey(hdPath, force);
    const pending = this.unlockPromises.get(key);
    if (pending) {
      return pending;
    }

    const promise = this.unlockInternal(
      hdPath,
      force,
      retryConnectionOpening,
      attempt
    );
    this.unlockPromises.set(key, promise);
    try {
      return await promise;
    } finally {
      if (this.unlockPromises.get(key) === promise) {
        this.unlockPromises.delete(key);
      }
    }
  }

  // A call without a path only needs the device connected and may resolve to
  // 'already unlocked', so it never shares with a call that derives a path.
  private getUnlockKey(hdPath?: string, force?: boolean) {
    const path = force ? this.hdPath : hdPath;
    return path ? `path:${this._toLedgerPath(path)}` : 'connect';
  }

  private async unlockInternal(
    hdPath?,
    force?: boolean,
    retryConnectionOpening = true,
    attempt?: LedgerAttemptState
  ): Promise<string> {
    attempt?.setStage?.('unlock');
    if (force) {
      hdPath = this.hdPath;
    }
    if (this.isUnlocked() && !hdPath) {
      return 'already unlocked';
    }
    const path = hdPath ? this._toLedgerPath(hdPath) : this.hdPath;

    let res: { address: string };
    try {
      res = await this.getLedgerAddress(path, attempt);
    } catch (e: any) {
      const message = e?.message || '';
      const isDisconnected =
        e.name === 'DisconnectedDeviceDuringOperation' ||
        e.name === 'DeviceDisconnectedWhileSendingError' ||
        /DisconnectedDeviceDuringOperation|DeviceDisconnectedWhileSendingError/i.test(
          message
        );
      const isConnectionOpening =
        retryConnectionOpening &&
        !e?.ledgerConnectionRecoveryAttempted &&
        isLedgerConnectionOpeningError(e);
      if (isDisconnected || isConnectionOpening) {
        await this.cleanUp();
        return this.unlockInternal(hdPath, force, false, attempt);
      } else {
        throw e;
      }
    }

    return res?.address;
  }

  addAccounts(n = 1) {
    return new Promise((resolve, reject) => {
      this.unlock()
        .then(async (_) => {
          const from = this.unlockedAccount;
          const to = from + n;
          for (let i = from; i < to; i++) {
            const path = this._getPathForIndex(i);
            let address: string;
            address = await this.unlock(path);

            const hdPathType = this.getHDPathType(path);
            this.accountDetails[toChecksumAddress(address)] = {
              hdPath: path,
              hdPathBasePublicKey: await this.getPathBasePublicKey(hdPathType),
              hdPathType,
            };

            address = address.toLowerCase();

            if (!this.accounts.includes(address)) {
              this.accounts.push(address);
            }
            this.page = 0;
          }
          resolve(this.accounts);
        })
        .catch(reject);
    });
  }

  getFirstPage() {
    this.page = 0;
    return this.__getPage(1);
  }

  getNextPage() {
    return this.__getPage(1);
  }

  getPreviousPage() {
    return this.__getPage(-1);
  }

  getAccounts() {
    return Promise.resolve(this.accounts.slice());
  }

  removeAccount(address) {
    if (
      !this.accounts.map((a) => a.toLowerCase()).includes(address.toLowerCase())
    ) {
      throw new Error(`Address ${address} not found in this keyring`);
    }
    this.accounts = this.accounts.filter(
      (a) => a.toLowerCase() !== address.toLowerCase()
    );
    const checksummedAddress = toChecksumAddress(address);
    delete this.accountDetails[checksummedAddress];
    delete this.paths[checksummedAddress];
  }

  // tx is an instance of the ethereumjs-transaction class.
  signTransaction(
    address,
    tx,
    _opts?: unknown,
    diagnosticsAttempt?: SigningAttempt
  ) {
    diagnosticsAttempt?.setStage('prepare');
    // make sure the previous transaction is cleaned up

    // transactions built with older versions of ethereumjs-tx have a
    // getChainId method that newer versions do not. Older versions are mutable
    // while newer versions default to being immutable. Expected shape and type
    // of data for v, r and s differ (Buffer (old) vs BN (new))
    if (typeof tx.getChainId === 'function') {
      // In this version of ethereumjs-tx we must add the chainId in hex format
      // to the initial v value. The chainId must be included in the serialized
      // transaction which is only communicated to ethereumjs-tx in this
      // value. In newer versions the chainId is communicated via the 'Common'
      // object.
      tx.v = bytesToHex(tx.getChainId());
      tx.r = '0x00';
      tx.s = '0x00';

      const rawTxHex = tx.serialize().toString('hex');

      return this._signTransaction(
        address,
        rawTxHex,
        (payload) => {
          tx.v = Buffer.from(payload.v, 'hex');
          tx.r = Buffer.from(payload.r, 'hex');
          tx.s = Buffer.from(payload.s, 'hex');
          return tx;
        },
        diagnosticsAttempt
      );
    }
    // For transactions created by newer versions of @ethereumjs/tx
    // Note: https://github.com/ethereumjs/ethereumjs-monorepo/issues/1188
    // It is not strictly necessary to do this additional setting of the v
    // value. We should be able to get the correct v value in serialization
    // if the above issue is resolved. Until then this must be set before
    // calling .serialize(). Note we are creating a temporarily mutable object
    // forfeiting the benefit of immutability until this happens. We do still
    // return a Transaction that is frozen if the originally provided
    // transaction was also frozen.
    const messageToSign = tx.getMessageToSign(false);
    let rawTxHex = Buffer.isBuffer(messageToSign)
      ? messageToSign.toString('hex')
      : stripHexPrefix(utils.bytesToHex(RLP.encode(messageToSign)));

    // FIXME: This is a temporary fix for the issue with the Ledger device, waiting for a fix from Ledger
    if (!Array.isArray(RLP.decode(Buffer.from(rawTxHex, 'hex')))) {
      console.log('rlpTx not an array');
      rawTxHex = Buffer.from(messageToSign).toString('hex');
    }

    return this._signTransaction(
      address,
      rawTxHex,
      (payload) => {
        // Because tx will be immutable, first get a plain javascript object that
        // represents the transaction. Using txData here as it aligns with the
        // nomenclature of ethereumjs/tx.
        const txData = tx.toJSON();
        // The fromTxData utility expects v,r and s to be hex prefixed
        txData.v = addHexPrefix(payload.v);
        txData.r = addHexPrefix(payload.r);
        txData.s = addHexPrefix(payload.s);
        // Adopt the 'common' option from the original transaction and set the
        // returned object to be frozen if the original is frozen.
        if (is1559Tx(txData)) {
          return FeeMarketEIP1559Transaction.fromTxData(txData);
        } else {
          return TransactionFactory.fromTxData(txData, {
            common: tx.common,
            freeze: Object.isFrozen(tx),
          });
        }
      },
      diagnosticsAttempt
    );
  }

  async _signTransaction(
    address,
    rawTxHex,
    handleSigning,
    diagnosticsAttempt?: SigningAttempt
  ) {
    const attempt = diagnosticsAttempt
      ? ledgerAttemptBySigningAttempt.get(diagnosticsAttempt)
      : undefined;
    const hdPath = await this.unlockAccountByAddress(
      address,
      attempt ?? undefined
    );
    await this.ensureEthApp(true, attempt ?? undefined);
    attempt?.setStage?.('sign');
    try {
      const signer = this.buildSigner(attempt ?? undefined);
      if (!signer) {
        throw new Error('Ledger: Device disconnected');
      }
      const res = toLegacySignaturePayload(
        await runDeviceAction(
          signer.signTransaction(
            this._toLedgerPath(hdPath),
            Buffer.from(rawTxHex, 'hex'),
            { skipOpenApp: true }
          ),
          attempt ?? undefined
        )
      );
      attempt?.setStage?.('finalize');
      const newOrMutatedTx = handleSigning(res);
      const valid = newOrMutatedTx.verifySignature();
      if (valid) {
        return newOrMutatedTx;
      } else {
        throw new Error('Ledger: The transaction signature is not valid');
      }
    } catch (err: any) {
      throw await toLedgerSigningError(
        err,
        'Ledger: Unknown error while signing transaction'
      );
    }
  }

  signMessage(
    withAccount,
    data,
    _opts?: unknown,
    diagnosticsAttempt?: SigningAttempt
  ) {
    return this.signPersonalMessage(
      withAccount,
      data,
      _opts,
      diagnosticsAttempt
    );
  }

  // For personal_sign, we need to prefix the message:
  async signPersonalMessage(
    withAccount,
    message,
    _opts?: unknown,
    diagnosticsAttempt?: SigningAttempt
  ) {
    diagnosticsAttempt?.setStage('prepare');
    const attempt = diagnosticsAttempt
      ? ledgerAttemptBySigningAttempt.get(diagnosticsAttempt)
      : undefined;
    try {
      const hdPath = await this.unlockAccountByAddress(
        withAccount,
        attempt ?? undefined
      );
      await this.ensureEthApp(true, attempt ?? undefined);
      attempt?.setStage?.('sign');
      const signer = this.buildSigner(attempt ?? undefined);
      if (!signer) {
        throw new Error('Ledger: Device disconnected');
      }
      const signature = toSignatureHex(
        await runDeviceAction(
          signer.signMessage(
            this._toLedgerPath(hdPath),
            Buffer.from(stripHexPrefix(message), 'hex'),
            { skipOpenApp: true }
          ),
          attempt ?? undefined
        )
      );
      attempt?.setStage?.('finalize');
      const addressSignedWith = recoverPersonalSignature({
        data: message,
        signature,
      });
      if (
        toChecksumAddress(addressSignedWith) !== toChecksumAddress(withAccount)
      ) {
        throw new Error(
          "Ledger: The signature doesn't match the right address"
        );
      }
      return signature;
    } catch (e: any) {
      throw toLedgerError(e, 'Ledger: Unknown error while signing message');
    }
  }

  async unlockAccountByAddress(address, attempt?: LedgerAttemptState) {
    const checksummedAddress = toChecksumAddress(address);
    if (!Object.keys(this.accountDetails).includes(checksummedAddress)) {
      throw new Error(
        `Ledger: Account for address '${checksummedAddress}' not found`
      );
    }
    const { hdPath } = this.accountDetails[checksummedAddress];
    const unlockedAddress: string = await this.unlock(
      hdPath,
      false,
      true,
      attempt
    );

    // unlock resolves to the address for the given hdPath as reported by the ledger device
    // if that address is not the requested address, then this account belongs to a different device or seed
    if (unlockedAddress.toLowerCase() !== address.toLowerCase()) {
      throw new Error(
        `Ledger: Account ${address} does not belong to the connected device`
      );
    }
    return hdPath;
  }

  async signTypedData(
    withAccount,
    data,
    options: any = {},
    diagnosticsAttempt?: SigningAttempt
  ) {
    diagnosticsAttempt?.setStage('prepare');
    const attempt = diagnosticsAttempt
      ? ledgerAttemptBySigningAttempt.get(diagnosticsAttempt)
      : undefined;
    const isV4 = options.version === 'V4';
    if (!isV4) {
      throw new Error(
        'Ledger: Only version 4 of typed data signing is supported'
      );
    }
    if (!data?.domain || !data?.types || !data?.message) {
      throw new Error('Ledger: Typed data payload is incomplete');
    }

    const hdPath = await this.unlockAccountByAddress(
      withAccount,
      attempt ?? undefined
    );
    try {
      await this.ensureEthApp(true, attempt ?? undefined);
      attempt?.setStage?.('sign');
      const signer = this.buildSigner(attempt ?? undefined);
      if (!signer) {
        throw new Error('Ledger: Device disconnected');
      }
      const signature = toSignatureHex(
        await runDeviceAction(
          signer.signTypedData(this._toLedgerPath(hdPath), data, {
            skipOpenApp: true,
          }),
          attempt ?? undefined
        )
      );
      attempt?.setStage?.('finalize');
      const addressSignedWith = recoverTypedSignature({
        data,
        signature,
        version: SignTypedDataVersion.V4,
      });
      if (
        toChecksumAddress(addressSignedWith) !== toChecksumAddress(withAccount)
      ) {
        throw new Error('Ledger: The signature doesnt match the right address');
      }
      return signature;
    } catch (e: any) {
      throw await toLedgerSigningError(
        e,
        'Ledger: Unknown error while signing message'
      );
    }
  }

  exportAccount() {
    throw new Error('Not supported on this device');
  }

  forgetDevice() {
    this.accounts = [];
    this.page = 0;
    this.unlockedAccount = 0;
    this.paths = {};
    this.accountDetails = {};
  }

  /* PRIVATE METHODS */

  async __getPage(increment) {
    this.page += increment;

    if (this.page <= 0) {
      this.page = 1;
    }
    const from = (this.page - 1) * this.perPage;
    const to = from + this.perPage;

    await this.unlock();
    const accounts = await this._getAccountsBIP44(from, to);

    return accounts;
  }
  async getAddresses(start: number, end: number) {
    const from = start;
    const to = end;
    await this.unlock();
    const accounts = await this._getAccountsBIP44(from, to);

    return accounts;
  }

  getIndexFromAddress(address: string) {
    const checksummedAddress = toChecksumAddress(address);
    if (!this.accountDetails[checksummedAddress]) {
      throw new Error(`Address ${address} not found`);
    }
    let index: null | number = null;
    const { hdPath } = this.accountDetails[checksummedAddress];
    if (/m\/44'\/60'\/(\d+)'\/0\/0/.test(hdPath)) {
      const res = hdPath.match(/m\/44'\/60'\/(\d+)'\/0\/0/);
      if (res && res[1]) {
        index = parseInt(res[1], 10);
      }
    } else {
      const checksummedAddress = toChecksumAddress(address);
      const arr = this.accountDetails[checksummedAddress].hdPath.split('/');
      index = Number(arr[arr.length - 1]);
    }
    return index;
  }

  authorizeHIDPermission() {
    this.hasHIDPermission = true;
  }

  async _getAccountsBIP44(from, to) {
    const accounts: Account[] = [];

    for (let i = from; i < to; i++) {
      const path = this._getPathForIndex(i);
      const address = await this.unlock(path);

      accounts.push({
        address,
        balance: null,
        index: i + 1,
      });
    }
    return accounts;
  }

  _getPathForIndex(index) {
    // Check if the path is BIP 44 (Ledger Live)
    return this._isLedgerLiveHdPath()
      ? `m/44'/60'/${index}'/0/0`
      : `${this.hdPath}/${index}`;
  }

  _isLedgerLiveHdPath() {
    return this.hdPath === "m/44'/60'/0'/0/0";
  }

  _toLedgerPath(path) {
    return path.toString().replace('m/', '');
  }

  private getHDPathType(path: string) {
    if (/^m\/44'\/60'\/(\d+)'\/0\/0$/.test(path)) {
      return HDPathType.LedgerLive;
    } else if (/^m\/44'\/60'\/0'\/0\/(\d+)$/.test(path)) {
      return HDPathType.BIP44;
    } else if (/^m\/44'\/60'\/0'\/(\d+)$/.test(path)) {
      return HDPathType.Legacy;
    }
    throw new Error('Invalid path');
  }
  private async getPathBasePublicKey(hdPathType: HDPathType) {
    const pathBase = this.getHDPathBase(hdPathType);
    const res = await this.getLedgerAddress(pathBase);

    return res.publicKey;
  }

  private getHDPathBase(hdPathType: HDPathType) {
    return HD_PATH_BASE[hdPathType];
  }

  private getHDPathTypeFromPath(hdPath: string) {
    return HD_PATH_TYPE[hdPath];
  }

  private async _fixAccountDetail(address: string) {
    const checksummedAddress = toChecksumAddress(address);
    const detail = this.accountDetails[checksummedAddress];

    // The detail is already fixed
    if (detail.hdPathBasePublicKey) {
      return;
    }
    // Check if the account is of the device
    // so we get address from the device by the hdPath
    const hdPathType = this.getHDPathType(detail.hdPath);

    // Account
    const res = await this.getLedgerAddress(detail.hdPath);
    const addressInDevice = res.address;

    // The address is not the same, so we don't need to fix
    if (!isSameAddress(addressInDevice, address)) {
      return;
    }

    // Right, we need to fix the account detail
    detail.hdPathType = hdPathType;
    detail.hdPathBasePublicKey = await this.getPathBasePublicKey(hdPathType);
  }

  // return top 3 accounts for each path type
  async getInitialAccounts() {
    await this.unlock();
    const defaultHDPath = this.hdPath;
    this.setHdPath(this.getHDPathBase(HDPathType.LedgerLive));
    const LedgerLiveAccounts = await this.getAddresses(0, 3);
    this.setHdPath(this.getHDPathBase(HDPathType.BIP44));
    const BIP44Accounts = await this.getAddresses(0, 3);
    this.setHdPath(this.getHDPathBase(HDPathType.Legacy));
    const LegacyAccounts = await this.getAddresses(0, 3);
    this.setHdPath(defaultHDPath);

    return {
      [HDPathType.LedgerLive]: LedgerLiveAccounts,
      [HDPathType.BIP44]: BIP44Accounts,
      [HDPathType.Legacy]: LegacyAccounts,
    };
  }

  async getCurrentAccounts() {
    await this.unlock();
    const addresses = await this.getAccounts();
    const pathBase = this.hdPath;
    const { publicKey: currentPublicKey } =
      await this.getLedgerAddress(pathBase);
    const hdPathType = this.getHDPathTypeFromPath(pathBase);
    const accounts: Account[] = [];
    for (let i = 0; i < addresses.length; i++) {
      const address = addresses[i];
      await this._fixAccountDetail(address);

      const detail = this.accountDetails[toChecksumAddress(address)];

      if (detail.hdPathBasePublicKey === currentPublicKey) {
        const info = this.getAccountInfo(address);
        if (info) {
          accounts.push(info);
        }
        continue;
      }

      // Live and BIP44 first account is the same
      // we need to check the first account when the path type is LedgerLive or BIP44
      if (
        hdPathType !== HDPathType.Legacy &&
        (detail.hdPathType === HDPathType.LedgerLive ||
          detail.hdPathType === HDPathType.BIP44)
      ) {
        const info = this.getAccountInfo(address);
        if (info?.index === 1) {
          const res = await this.getLedgerAddress(detail.hdPath);
          if (isSameAddress(res.address, address)) {
            accounts.push(info);
          }
        }
      }
    }

    return accounts;
  }

  getAccountInfo(address: string) {
    const detail = this.accountDetails[toChecksumAddress(address)];
    if (detail) {
      const { hdPath, hdPathType, hdPathBasePublicKey } = detail;
      return {
        address,
        index: this.getIndexFromPath(hdPath, hdPathType) + 1,
        balance: null,
        hdPathType,
        hdPathBasePublicKey,
      };
    }
  }

  private getIndexFromPath(path: string, hdPathType?: HDPathType) {
    switch (hdPathType) {
      case HDPathType.BIP44:
        return parseInt(path.split('/')[5]);
      case HDPathType.Legacy:
        return parseInt(path.split('/')[4]);
      case HDPathType.LedgerLive:
        return parseInt(path.split('/')[3]);
      default:
        throw new Error('Invalid path');
    }
  }

  async setHDPathType(hdPathType: HDPathType) {
    const hdPath = this.getHDPathBase(hdPathType);
    this.setHdPath(hdPath);
  }

  async setCurrentUsedHDPathType() {
    const key = await this.getPathBasePublicKey(HDPathType.Legacy);
    this.usedHDPathTypeList[key] = this.getHDPathTypeFromPath(this.hdPath);
  }

  async getCurrentUsedHDPathType() {
    const key = await this.getPathBasePublicKey(HDPathType.Legacy);
    return this.usedHDPathTypeList[key];
  }

  private async getLedgerAddress(path: string, attempt?: LedgerAttemptState) {
    attempt?.setStage?.('derive');
    await this.ensureEthApp(true, attempt);
    const signer = this.buildSigner(attempt);
    if (!signer) {
      throw new Error('Ledger: Device disconnected');
    }

    return runDeviceAction(
      signer.getAddress(this._toLedgerPath(path), {
        checkOnDevice: false,
        returnChainCode: true,
        skipOpenApp: true,
      }),
      attempt
    );
  }

  openEthApp = (): Promise<void> => this.ensureEthApp();

  quitApp = async (): Promise<void> => {
    beginLedgerOperation();
    try {
      await this.makeApp();
      await this.ensureDeviceReady();

      const result = await getDmk().sendCommand({
        sessionId: sessionId!,
        command: new CloseAppCommand(),
      });

      if (!isSuccessCommandResult(result)) {
        throw result.error;
      }

      await this.cleanUp();
    } finally {
      endLedgerOperation();
    }
  };

  getAppAndVersion = async (): Promise<{
    appName: string;
    version: string;
  }> => {
    beginLedgerOperation();
    try {
      await this.makeApp();
      await this.ensureDeviceReady();

      const result = await getDmk().sendCommand({
        sessionId: sessionId!,
        command: new GetAppAndVersionCommand(),
      });

      if (!isSuccessCommandResult(result)) {
        throw result.error;
      }

      const { name: appName, version } = result.data;
      return {
        appName,
        version,
      };
    } finally {
      endLedgerOperation();
    }
  };
}

registerSigningDiagnosticsProvider('ledger', (keyring, error, attempt) =>
  (keyring as LedgerBridgeKeyring).getLedgerSigningDiagnostics?.(error, attempt)
);

export default LedgerBridgeKeyring;
