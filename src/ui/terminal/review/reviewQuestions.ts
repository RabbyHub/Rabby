import type { ParsedTypedDataActionData } from '@rabby-wallet/rabby-action';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import type { ParsedSigningState } from '../pages/Security/Signatures/actions/useParsedSigningAction';

/** What a request is about, which decides what is checked and asked. */
export type ReviewScenario =
  | 'swap'
  | 'send'
  | 'approve'
  | 'permit'
  | 'typedData'
  | 'message'
  | 'other';

/** `other` is any request that is not known to be one of the rest. */
export const reviewScenarioOf = (
  parsed: ParsedSigningState,
  signingKind: RequestView['signingKind']
): ReviewScenario => {
  if (parsed.status === 'text' || signingKind === 'personal_sign') {
    return 'message';
  }
  if (parsed.status !== 'transaction' && parsed.status !== 'typed_data') {
    return 'other';
  }
  // Several actions in one request are no single scenario.
  if (parsed.actions.length !== 1) return 'other';

  const data = parsed.actions[0].data as ParsedTypedDataActionData;
  if (data.swap || data.crossToken || data.crossSwapToken) return 'swap';
  if (data.send || data.sendNFT) return 'send';
  if (data.approveToken || data.approveNFT || data.approveNFTCollection) {
    return 'approve';
  }
  if (data.permit || data.permit2 || data.batchPermit2) return 'permit';
  return parsed.status === 'typed_data' ? 'typedData' : 'other';
};
