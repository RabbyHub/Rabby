import { toTerminalTx } from './gasPayment';
import { bytesToHex } from '@ethereumjs/util';
import type keyringService from '../keyring';
import { createHardwareTerminalExecutor } from './hardwareExecutor';
import type {
  HardwareSigningPayload,
  TerminalHardwareKeyring,
} from './hardwareExecutor';
import {
  broadcastVerifiedTransaction,
  buildTransaction,
  preparePayment,
} from './txExecutor';
import type { KeyringTxPayload, TxNetwork } from './txExecutor';

type Keyrings = Pick<
  typeof keyringService,
  | 'isUnlocked'
  | 'getKeyringForAccount'
  | 'signPersonalMessage'
  | 'signTypedMessage'
  | 'signTransaction'
>;

export type HardwarePayload =
  | Exclude<HardwareSigningPayload, { signingKind: 'eth_sendTransaction' }>
  | (Extract<HardwareSigningPayload, { signingKind: 'eth_sendTransaction' }> &
      Omit<KeyringTxPayload, 'keyringType'> & {
        resolveNetwork(chainId: number): TxNetwork;
      });

export function createHardwareKeyringExecutor(
  input: HardwarePayload,
  keyrings: Keyrings,
  isPending: () => boolean,
  stage: (result: string, rawTx?: ReturnType<typeof toTerminalTx>) => void
) {
  // The device executor validates the review. Keep the wire fees and pinned
  // network resolver in this background adapter, outside the review schema.
  const { requestId, revision, accountRef, keyringType } = input;
  const record: HardwareSigningPayload =
    input.signingKind === 'eth_sendTransaction'
      ? {
          requestId,
          revision,
          accountRef,
          keyringType,
          signingKind: input.signingKind,
          payload: input.payload,
        }
      : input;
  let submitted: ReturnType<typeof toTerminalTx> | undefined;
  return createHardwareTerminalExecutor({
    isUnlocked: () => keyrings.isUnlocked(),
    resolvePayload: (id) =>
      id === requestId && isPending() ? record : undefined,
    onVerifiedResult: (result) =>
      stage(
        'signature' in result ? result.signature : result.txHash,
        submitted
      ),
    async getKeyringForAccount(
      address,
      type,
      signal
    ): Promise<TerminalHardwareKeyring | undefined> {
      const device = await keyrings.getKeyringForAccount(address, type);
      const active = () =>
        !signal.aborted &&
        isPending() &&
        keyrings.isUnlocked() === true &&
        device?.type === type;
      if (!active()) return;
      // A shared device can be used elsewhere while we wait for an RPC.
      // Only invoke its cancellation hook during our own signing call.
      let signing = false;
      const sign = async <T>(invoke: () => Promise<T>) => {
        if (!active()) return;
        signing = true;
        try {
          return await invoke();
        } finally {
          signing = false;
        }
      };
      return {
        type,
        cancel() {
          if (signing)
            return (device.cancelPendingWork ?? device.cancel)?.call(device);
        },
        signPersonalMessage: (from, data) =>
          sign(() => keyrings.signPersonalMessage(device, { from, data })),
        signTypedData: (from, data, version) =>
          sign(() =>
            keyrings.signTypedMessage(device, { from, data }, { version })
          ),
        async signAndBroadcastTransaction(from, payload, _signal, options) {
          if (
            input.signingKind !== 'eth_sendTransaction' ||
            input.from !== from ||
            !active()
          )
            return;
          // Only the device call can report user rejection. An RPC error
          // (even code 4001) cannot establish that signing did not happen.
          let network: TxNetwork;
          let submit;
          let tx: Awaited<ReturnType<typeof buildTransaction>>;
          try {
            network = input.resolveNetwork(payload.chainId);
            tx = await buildTransaction(
              { ...input, payload },
              network,
              options?.gasOverride
            );
            if (!active()) return;
            submit = await preparePayment(network, tx, options);
          } catch {
            return;
          }
          if (!active()) return;
          const digest = bytesToHex(tx.getHashedMessageToSign());
          const signed = await sign(() =>
            keyrings.signTransaction(device, tx, from)
          );
          if (!signed) return;
          const hash = await broadcastVerifiedTransaction(
            signed,
            tx,
            digest,
            from,
            network,
            active,
            submit
          ).catch(() => undefined);
          if (hash) submitted = toTerminalTx(tx, from);
          return hash;
        },
      };
    },
  });
}
