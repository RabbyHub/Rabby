import { bytesToHex, toChecksumAddress } from '@ethereumjs/util';
import { KEYRING_CLASS } from 'consts';
import type keyringService from '../keyring';
import { toTerminalTx } from './gasPayment';
import { createHardwareTerminalExecutor } from './hardwareExecutor';
import type {
  HardwareSigningPayload,
  TerminalHardwareKeyring,
} from './hardwareExecutor';
import { beginTerminalQRSession } from './qrSession';
import type { TerminalQRKeyringLike } from './qrSession';
import {
  broadcastVerifiedTransaction,
  buildTransaction,
  preparePayment,
} from './txExecutor';
import type { KeyringTxPayload, TxNetwork } from './txExecutor';
import type { TerminalHardwareStage } from './types';

type Keyrings = Pick<
  typeof keyringService,
  | 'isUnlocked'
  | 'getKeyringForAccount'
  | 'signPersonalMessage'
  | 'signTypedMessage'
  | 'signTransaction'
> &
  Partial<Pick<typeof keyringService, 'persistUpdate'>>;

type HardwareExtra = {
  verifyOriginPermission?(): boolean;
};

export type HardwarePayload =
  | (Exclude<HardwareSigningPayload, { signingKind: 'eth_sendTransaction' }> &
      HardwareExtra)
  | (Extract<HardwareSigningPayload, { signingKind: 'eth_sendTransaction' }> &
      Omit<KeyringTxPayload, 'keyringType'> &
      HardwareExtra & {
        resolveNetwork(chainId: number): TxNetwork;
      });

async function migrateOneKeyAccountOnSigned(
  keyrings: Keyrings,
  device: any,
  address: string
) {
  if (device?.type !== KEYRING_CLASS.HARDWARE.ONEKEY || !device.accountDetails)
    return;
  try {
    const checksummed = toChecksumAddress(address);
    const details = device.accountDetails[checksummed];
    if (details && !details.version) {
      device.accountDetails[checksummed] = {
        ...details,
        version: 2,
        passphraseState: device.passphraseState,
      };
      await keyrings.persistUpdate?.();
    }
  } catch {
    // Migration persistence must never roll back a completed device signature.
  }
}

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
      : input.signingKind === 'eth_signTypedData_v3'
      ? {
          requestId,
          revision,
          accountRef,
          keyringType: input.keyringType,
          signingKind: input.signingKind,
          payload: input.payload,
          typedDataJson: input.typedDataJson,
        }
      : input.signingKind === 'eth_signTypedData_v4'
      ? {
          requestId,
          revision,
          accountRef,
          keyringType,
          signingKind: input.signingKind,
          payload: input.payload,
          typedDataJson: input.typedDataJson,
        }
      : {
          requestId,
          revision,
          accountRef,
          keyringType,
          signingKind: input.signingKind,
          payload: input.payload,
        };
  let submitted: ReturnType<typeof toTerminalTx> | undefined;
  let emitStage: ((stage: TerminalHardwareStage) => void) | undefined;
  let notifyQRReady: (() => void) | undefined;
  const executor = createHardwareTerminalExecutor({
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
      if (input.verifyOriginPermission && !input.verifyOriginPermission()) {
        return;
      }
      const device = await keyrings.getKeyringForAccount(address, type);
      const active = () =>
        !signal.aborted &&
        isPending() &&
        keyrings.isUnlocked() === true &&
        device?.type === type &&
        (!input.verifyOriginPermission || input.verifyOriginPermission());
      if (!active()) return;
      // A shared device can be used elsewhere while we wait for an RPC.
      // Only invoke its cancellation hook during our own signing call.
      let signing = false;
      let qrSession: ReturnType<typeof beginTerminalQRSession> | undefined;
      const sign = async <T>(invoke: () => Promise<T>) => {
        if (!active()) return;
        if (type === KEYRING_CLASS.HARDWARE.KEYSTONE) {
          qrSession = beginTerminalQRSession({
            terminalRequestId: requestId,
            accountRef: address,
            device: device as TerminalQRKeyringLike,
            onPayloadReady: () => notifyQRReady?.(),
          });
          if (!qrSession) return;
        }
        signing = true;
        try {
          return await invoke();
        } finally {
          signing = false;
          qrSession?.finish();
          qrSession = undefined;
        }
      };
      return {
        type,
        cancel() {
          if (!signing) return;
          if (qrSession) {
            const owned = qrSession;
            qrSession = undefined;
            return owned.cancelOwned();
          }
          // LedgerBridgeKeyring exposes cleanUp() instead of cancel().
          return (
            device.cancelPendingWork ??
            device.cancel ??
            device.cancelSignRequest ??
            device.cleanUp
          )?.call(device);
        },
        signPersonalMessage: (from, data) =>
          sign(async () => {
            const sig = await keyrings.signPersonalMessage(device, {
              from,
              data,
            });
            await migrateOneKeyAccountOnSigned(keyrings, device, from);
            return sig;
          }),
        signTypedData: (from, data, version) =>
          sign(async () => {
            const sig = await keyrings.signTypedMessage(
              device,
              { from, data },
              { version }
            );
            await migrateOneKeyAccountOnSigned(keyrings, device, from);
            return sig;
          }),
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
          } catch (error) {
            if (!active()) return;
            const message =
              error instanceof Error ? error.message : 'Preparation failed';
            throw Object.assign(new Error(message), {
              terminalHardwareCode: 'preparation_failed',
            });
          }
          if (!active()) return;
          const digest = bytesToHex(tx.getHashedMessageToSign());
          const signed = await sign(() =>
            keyrings.signTransaction(device, tx, from)
          );
          if (!signed) return;
          if (!active()) return;
          await migrateOneKeyAccountOnSigned(keyrings, device, from);
          emitStage?.('broadcasting');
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
  return {
    cancelPending: executor.cancelPending,
    async execute(request, options) {
      emitStage = options?.onHardwareStage;
      notifyQRReady = options?.onHardwareQRReady;
      try {
        return await executor.execute(request, options);
      } finally {
        emitStage = undefined;
        notifyQRReady = undefined;
      }
    },
  };
}
