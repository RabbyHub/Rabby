import React, { useEffect } from 'react';
import { useRabbyDispatch } from '../store';
import {
  BROADCAST_TO_UI_EVENTS,
  BROADCAST_TO_UI_EVENTS_PAYLOAD,
  runBroadcastDispose,
} from '@/utils/broadcastToUI';
import { onBroadcastToUI } from './broadcastToUI';
import { useCurrentAccount } from '../hooks/backgroundState/useAccount';

export function useSyncCurrentAccount() {
  const dispatch = useRabbyDispatch();

  useEffect(() => {
    const onAccountsChanged = (
      account: BROADCAST_TO_UI_EVENTS_PAYLOAD['accountsChanged']
    ) => {
      dispatch.account.setCurrentAccount({
        currentAccount: {
          ...account,
          type: account.type || '',
        },
      });
      dispatch.account.onAccountChanged(account.address);
    };

    const disposes = [
      onBroadcastToUI(
        BROADCAST_TO_UI_EVENTS.accountsChanged,
        onAccountsChanged
      ),
    ];

    return () => {
      runBroadcastDispose(disposes);
    };
  }, [dispatch.account]);
}

export function withAccountChange<P>(WrappedComponent: React.ComponentType<P>) {
  const ComponentWithAccountChange = (props: P) => {
    const account = useCurrentAccount();
    useSyncCurrentAccount();
    return (
      <WrappedComponent
        {...props}
        key={`${account?.address}-${account?.type}`}
      />
    );
  };
  return ComponentWithAccountChange;
}
