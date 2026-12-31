import { z } from 'zod';
import type {
  TerminalSignerExecutor,
  TerminalSigningRequestView,
} from './types';

// The injected port owns transport timeouts. Never retry an ambiguous call.
export type TerminalSignerPort = (
  request: TerminalSigningRequestView
) => Promise<unknown>;

const value = z.string().trim().min(1);
const receipt = z
  .strictObject({ signature: value.optional(), txHash: value.optional() })
  .refine(({ signature, txHash }) => !!(signature || txHash));
const deviceRejection = z.strictObject({
  code: z.literal('DEVICE_REJECTED'),
  confirmedNotExecuted: z.literal(true),
});

function createExecutor(
  kind: TerminalSigningRequestView['signerKind'],
  sign: TerminalSignerPort
): TerminalSignerExecutor {
  return {
    async execute(request) {
      try {
        if (request.signerKind !== kind) return 'uncertain';
        const result = await sign(request);
        if (receipt.safeParse(result).success) return 'signed';
        if (kind === 'hardware' && deviceRejection.safeParse(result).success)
          return 'rejected';
      } catch {
        // Even a thrown rejection does not establish non-execution.
      }
      return 'uncertain';
    },
  };
}

export const createSoftwareSignerExecutor = (sign: TerminalSignerPort) =>
  createExecutor('software', sign);

export const createHardwareSignerExecutor = (sign: TerminalSignerPort) =>
  createExecutor('hardware', sign);
