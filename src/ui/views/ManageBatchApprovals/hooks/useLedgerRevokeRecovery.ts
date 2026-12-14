import React from 'react';
import { EVENTS } from '@/constant';
import eventBus from '@/eventBus';
import { useLedgerStatus } from '@/ui/component/ConnectStatus/useLedgerStatus';
import {
  isLedgerConnectionRecoverableError,
  isLedgerDisconnectedError,
  isLedgerLockError,
} from '@/ui/utils/ledger';
import { BatchRevokeTaskType } from './useBatchRevokeTask';

export const useLedgerRevokeRecovery = (task: BatchRevokeTaskType) => {
  const { status } = useLedgerStatus();
  const { pause, addRevokeTask, currentApprovalRef } = task;
  const [
    visibleLedgerConnectModal,
    setVisibleLedgerConnectModal,
  ] = React.useState(false);

  React.useEffect(() => {
    const listener = (msg) => {
      const message = String(msg || '');
      if (
        isLedgerLockError(message) ||
        isLedgerConnectionRecoverableError(message)
      ) {
        setVisibleLedgerConnectModal(true);
        pause();

        if (!isLedgerDisconnectedError(message)) {
          addRevokeTask(currentApprovalRef.current!, 1);
        }
      }
    };

    eventBus.addEventListener(EVENTS.COMMON_HARDWARE.REJECTED, listener);

    return () => {
      eventBus.removeEventListener(EVENTS.COMMON_HARDWARE.REJECTED, listener);
    };
  }, [addRevokeTask, pause, currentApprovalRef]);

  React.useEffect(() => {
    if (task.status === 'active' && status === 'DISCONNECTED') {
      eventBus.emit(EVENTS.COMMON_HARDWARE.REJECTED, 'DISCONNECTED');
    }
  }, [task.status, status]);

  return [visibleLedgerConnectModal, setVisibleLedgerConnectModal] as const;
};
