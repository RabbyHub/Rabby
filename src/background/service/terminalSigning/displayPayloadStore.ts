export type TerminalDisplayPayload =
  | {
      readonly kind:
        | 'eth_signTypedData_v1'
        | 'eth_signTypedData_v3'
        | 'eth_signTypedData_v4';
      readonly typedDataJson: string;
    }
  | {
      readonly kind: 'personal_sign';
      readonly message: string;
    }
  | {
      readonly kind: 'eth_sendTransaction';
      readonly tx: {
        readonly from: string;
        readonly to?: string;
        readonly value?: string;
        readonly data?: string;
        readonly nonce?: string;
        readonly gas?: string;
        readonly gasPrice?: string;
        readonly maxFeePerGas?: string;
        readonly maxPriorityFeePerGas?: string;
      };
    };

const MAX_ENTRIES = 200;
const store = new Map<string, TerminalDisplayPayload>();

export function saveTerminalDisplayPayload(
  requestId: string,
  payload: TerminalDisplayPayload
) {
  if (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
  }
  store.set(requestId, payload);
}

export function getTerminalDisplayPayload(
  requestId: string
): TerminalDisplayPayload | undefined {
  return store.get(requestId);
}
