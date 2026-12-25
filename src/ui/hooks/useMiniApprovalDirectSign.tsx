import { useCallback } from 'react';
import React from 'react';
import {
  KEYRING_CLASS,
  KEYRING_TYPE,
  WALLETCONNECT_STATUS_MAP,
} from '@/constant';
import type { RetryUpdateType } from '@/background/utils/errorTxRetry';
import { useApproval, useWallet } from '../utils';
import { create } from 'zustand';
import { resolveSignTxPendingScope } from '@/utils/preExecScope';
import { useRequest } from 'ahooks';

const useDirectSigningStore = create<{ directSigning: boolean }>()(() => ({
  directSigning: false,
}));

const setDirectSigningState = (directSigning: boolean) =>
  useDirectSigningStore.setState({ directSigning });

export const useDirectSigning = () =>
  useDirectSigningStore((state) => state.directSigning);
export const useSetDirectSigning = () => setDirectSigningState;

export const DirectSubmitProvider = ({
  children,
}: React.PropsWithChildren<unknown>) => <>{children}</>;

export const useResetDirectSignState = () => {
  const setDirectSigning = useSetDirectSigning();

  const resetState = useCallback(() => {
    setDirectSigning(false);
  }, [setDirectSigning]);

  return resetState;
};

export const AbortedDirectSubmitErrorCode = 'AbortedDirectSubmitError';
export class AbortedDirectSubmitError extends Error {
  public readonly code: string;
  public readonly statusCode?: number;

  constructor(
    message: string,
    code: string = AbortedDirectSubmitErrorCode,
    statusCode?: number
  ) {
    super(message);

    Object.setPrototypeOf(this, new.target.prototype);

    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

export const isAbortedDirectSubmitError = (e: any) => {
  if (
    e instanceof AbortedDirectSubmitError &&
    e.code === AbortedDirectSubmitErrorCode
  ) {
    return true;
  }
  return false;
};

export const useStartDirectSigning = () => {
  const setDirectSigning = useSetDirectSigning();

  return useCallback(async () => {
    // const waitingDirectSignReSult = () =>
    //   new Promise<void>((resolve, reject) => {
    //     eventBus.once(EVENTS.DIRECT_SIGN, ({ error }) => {
    //       setDirectSigning(false);
    //       if (!error) {
    //         resolve();
    //       } else {
    //         reject(error);
    //       }
    //     });
    //   });
    setDirectSigning(true);
    // await waitingDirectSignReSult();
  }, [setDirectSigning]);
};

export const supportedDirectSign = (type: string) => {
  return [
    KEYRING_TYPE.SimpleKeyring,
    KEYRING_TYPE.HdKeyring,
    KEYRING_CLASS.HARDWARE.LEDGER,
    KEYRING_CLASS.HARDWARE.ONEKEY,
  ].includes(type);
};

export const supportedHardwareDirectSign = (type: string) => {
  return [
    KEYRING_CLASS.HARDWARE.LEDGER,
    KEYRING_CLASS.HARDWARE.ONEKEY,
  ].includes(type);
};

export const useGetTxFailedResultInWaiting = ({
  nonce,
  chainId,
  status,
  from,
  description,
  showOriginDesc,
}: {
  nonce?: string;
  chainId?: number;
  status: number;
  from?: string;
  description?: string;
  showOriginDesc?: () => string | undefined;
}) => {
  const wallet = useWallet();
  const [getApproval] = useApproval(null);

  const { data, error } = useRequest(
    async (): Promise<[string, RetryUpdateType]> => {
      const originDesc = showOriginDesc?.();
      if (originDesc) {
        return [originDesc, 'origin'];
      }

      if (
        ![
          WALLETCONNECT_STATUS_MAP.FAILED,
          WALLETCONNECT_STATUS_MAP.REJECTED,
        ].includes(status)
      ) {
        return [description || '', 'origin'];
      }

      const approval = await getApproval();

      if (
        approval?.data?.approvalType === 'SignTx' &&
        nonce &&
        chainId &&
        from
      ) {
        const txFailedResult = await wallet.getTxFailedResult(
          description || ''
        );

        if (txFailedResult?.[1] === 'nonce') {
          const recommendNonce = await wallet.setRetryTxRecommendNonce({
            from: from,
            chainId: chainId,
            nonce: nonce,
            // as SignTx resolves it for the failed tx's own nonce
            scope: resolveSignTxPendingScope({
              origin: approval.data.origin,
              ga: (approval.data.params as any)?.$ctx?.ga,
            }),
          });

          return wallet.getTxFailedResult(description || '', {
            nonce: recommendNonce,
          });
        }

        return txFailedResult;
      }

      return [description, 'origin'] as [string, RetryUpdateType];
    },
    { refreshDeps: [nonce, chainId, status, from, description] }
  );

  // Not the message for an earlier status after a failed lookup.
  return { value: error ? undefined : data };
};
