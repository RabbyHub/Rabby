import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';

/** Closed without a signature. */
export const UNSIGNED: RequestView['status'][] = [
  'rejected',
  'expired',
  'cancelled',
  'blocked',
  'unavailable',
];
