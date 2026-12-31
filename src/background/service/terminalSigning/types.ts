import type { TerminalSigningData, TerminalSigningKind } from './registry';

export type TerminalApprovalComponent =
  | 'Inline'
  | 'DappPopup'
  | 'TerminalReview';

export type TerminalSigningStatus =
  | 'queued'
  | 'awaitingApproval'
  | 'transferring'
  | 'signing'
  | 'signed'
  | 'rejected'
  | 'expired'
  | 'cancelled'
  | 'blocked'
  | 'unavailable'
  | 'sealed'
  | 'uncertain';

export type TerminalRiskLevel = 'none' | 'low' | 'medium' | 'high' | 'critical';
export type TerminalPolicyDecision =
  | 'eligible'
  | 'review'
  | 'deny'
  | 'unavailable';

export interface TerminalApprovalRef {
  readonly requestId: string;
  readonly stepId: string;
  readonly approvalId: string;
  readonly approvalComponent: TerminalApprovalComponent;
  readonly revision: number;
  readonly ownerGeneration: number;
}

export interface TerminalHandoffToken {
  readonly requestId: string;
  readonly handoffId: string;
  readonly revision: number;
  readonly expiresAt: number;
}

export interface TerminalSigningSession {
  readonly locked: boolean;
  readonly accountRef: string;
  readonly chainId: number;
}

export type TerminalCallerSurface = 'terminalWebsite' | 'browserDapp';

export interface TerminalSigningIntent {
  readonly origin: string;
  readonly scope: 'external' | 'internal';
  /** Supplied by the trusted caller, never inferred from a site's URL. */
  readonly callerSurface?: TerminalCallerSurface;
  readonly operation: string;
  /** A known protocol action carried by a generic signing operation. */
  readonly action?: string;
  readonly accountRef: string;
  readonly chainId: number;
  readonly signerKind: 'software' | 'hardware';
  readonly summary: {
    readonly title: string;
    readonly description?: string;
  };
}

export type TerminalAllowlistMatch =
  | 'matched'
  | 'unmatched'
  | 'blocked'
  | 'not_applicable';

export interface TerminalPolicyEvaluation {
  decision: TerminalPolicyDecision;
  riskLevel: TerminalRiskLevel;
  reasons: string[];
  allowlistMatch: TerminalAllowlistMatch;
  policyVersion: number;
  /** Verified semantic action title returned by a matched internal module rule. */
  actionTitle?: string;
}

type Presentation = Pick<
  TerminalSigningIntent,
  'operation' | 'action' | 'summary'
>;

export interface TerminalHardwareDeviceInfo {
  readonly keyringType: string;
  readonly brandName?: string;
}

export type TerminalHardwareStage =
  | 'connecting'
  | 'confirming'
  | 'broadcasting';

export type TerminalHardwareErrorCode =
  | 'device_rejected'
  | 'ledger_locked'
  | 'ledger_blind_signing'
  | 'ledger_blind_signing_or_clear_signing'
  | 'ledger_firmware'
  | 'onekey_permission'
  | 'keystone_locked'
  | 'keystone_home_page'
  | 'keystone_mismatched_wallet'
  | 'keystone_password_error'
  | 'device_disconnected'
  | 'preparation_failed'
  | 'timeout'
  | 'unknown';

export type TerminalConfirmBlockReason =
  | 'extraFeeProtection'
  | 'securityEngine';

export type TerminalSigningContext = Omit<
  TerminalSigningIntent,
  keyof Presentation
> & {
  readonly approvalComponent?: TerminalApprovalComponent;
  readonly agentSelfSigning?: boolean;
  readonly hardwareDevice?: TerminalHardwareDeviceInfo;
  readonly confirmBlockedReason?: TerminalConfirmBlockReason;
};

export type TypedTerminalSigningInput = TerminalSigningContext &
  TerminalSigningData &
  Partial<Presentation>;

export type TerminalSigningInput =
  | TypedTerminalSigningInput
  | (TerminalSigningContext &
      Presentation & {
        readonly signingKind?: never;
        readonly payload?: never;
      });

export interface TerminalSigningRequestView extends TerminalSigningIntent {
  readonly batchStep?: {
    readonly batchId: string;
    readonly index: number;
    readonly total: number;
    readonly hash?: string;
  };
  readonly signingKind: TerminalSigningKind | undefined;
  readonly policyVersion: number;
  readonly allowlistMatch: TerminalAllowlistMatch;
  /** Declarative semantic action label from a verified internal module manifest. */
  readonly actionLabel?: string;
  readonly requestId: string;
  readonly stepId: string;
  readonly status: TerminalSigningStatus;
  readonly revision: number;
  readonly riskLevel: TerminalRiskLevel;
  readonly policyDecision: TerminalPolicyDecision;
  readonly policyReasons: readonly string[];
  readonly activeApproval?: TerminalApprovalRef;
  readonly aiReview: {
    readonly status: 'placeholder' | 'ready' | 'unavailable';
    readonly summary?: string;
    readonly redacted: true;
  };
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly settledAt?: number;
  readonly outcomeReason?:
    | 'sessionChanged'
    | 'dryRun'
    | 'deviceRejected'
    | 'unknownResult';
  readonly executionMode?: 'dryRun' | 'live';
  readonly hardwareDevice?: TerminalHardwareDeviceInfo;
  readonly hardwareStage?: TerminalHardwareStage;
  readonly hardwareErrorCode?: TerminalHardwareErrorCode;
  readonly hardwareError?: string;
  readonly confirmBlockedReason?: TerminalConfirmBlockReason;
}

export interface TerminalGasOverride {
  readonly gasLimit?: string;
  readonly gasPrice?: string;
  readonly maxFeePerGas?: string;
  readonly maxPriorityFeePerGas?: string;
}

export interface TerminalGasQuote {
  reason?:
    | 'network'
    | 'transaction'
    | 'session'
    | 'service'
    | 'ineligible'
    | 'invalidQuote'
    | 'connection';
  id: string;
  accountId?: string;
  status: 'ready' | 'login' | 'insufficient' | 'unsupported' | 'unavailable';
  estimate?: number;
  max?: number;
  overhead?: number;
  free: boolean;
  promotion?: string;
  gasUsed?: number;
}
export interface TerminalDecideOptions {
  readonly payment?:
    | { method: 'native' }
    | { method: 'gasAccount' | 'gasless'; quoteId: string };
  readonly gasOverride?: TerminalGasOverride;
}

export interface TerminalSignerExecutor {
  execute(
    request: TerminalSigningRequestView,
    options?: TerminalDecideOptions & {
      approvalId?: string;
      onBatchHash?: (hash: string) => void;
      onHardwareStage?: (stage: TerminalHardwareStage) => void;
      onHardwareErrorCode?: (code: TerminalHardwareErrorCode) => void;
      onHardwareError?: (message: string) => void;
      onHardwareQRReady?: () => void;
    }
  ): Promise<'signed' | 'dryRun' | 'rejected' | 'retryable' | 'uncertain'>;
}
