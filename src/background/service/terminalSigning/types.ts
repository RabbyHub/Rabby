export type TerminalApprovalComponent = 'Inline' | 'DappPopup' | 'TerminalReview';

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

export type TerminalRiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type TerminalPolicyDecision = 'eligible' | 'review' | 'deny' | 'unavailable';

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

export interface TerminalSigningIntent {
  readonly origin: string;
  readonly scope: 'external' | 'internal';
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

export interface TerminalSigningInput extends TerminalSigningIntent {
  readonly approvalComponent?: TerminalApprovalComponent;
  readonly agentSelfSigning?: boolean;
}

export interface TerminalSigningRequestView extends TerminalSigningIntent {
  readonly requestId: string;
  readonly stepId: string;
  readonly status: TerminalSigningStatus;
  readonly revision: number;
  readonly riskLevel: TerminalRiskLevel;
  readonly policyDecision: TerminalPolicyDecision;
  readonly policyReasons: readonly ('agentGrant' | 'agentSelf' | 'verifyIntent')[];
  readonly activeApproval?: TerminalApprovalRef;
  readonly aiReview: {
    readonly status: 'placeholder' | 'ready' | 'unavailable';
    readonly summary?: string;
    readonly redacted: true;
  };
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly settledAt?: number;
  readonly outcomeReason?: 'sessionChanged' | 'dryRun' | 'unknownResult';
}

export interface TerminalSignerExecutor {
  execute(request: TerminalSigningRequestView): Promise<'signed' | 'dryRun'>;
}
