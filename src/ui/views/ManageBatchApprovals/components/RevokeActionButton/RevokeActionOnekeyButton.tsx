import { isOneKeyDisconnectError } from '@/ui/utils/onekey';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useOneKeyStatus } from '@/ui/component/ConnectStatus/useOneKeyStatus';
import { EVENTS, WALLET_BRAND_CONTENT } from '@/constant';
import { ReactComponent as OnekeyPressSVG } from '@/ui/assets/onekey-press.svg';
import eventBus from '@/eventBus';
import { OneKey } from '@/ui/views/CommonPopup/OneKey';
import { BatchRevokeTaskType } from '../../hooks/useBatchRevokeTask';
import { HardwareRevokeActionButton } from './HardwareRevokeActionButton';

export const RevokeActionOnekeyButton: React.FC<{
  task: BatchRevokeTaskType;
  onDone?: () => void;
}> = ({ task, onDone }) => {
  const { t } = useTranslation();
  const { status, checkStatus } = useOneKeyStatus({
    enabled: task.status === 'active',
  });

  const [disconnectTipsModal, setDisconnectTipsModal] = React.useState(false);
  const handledDisconnectRef = React.useRef(false);

  React.useEffect(() => {
    const listener = (msg) => {
      if (isOneKeyDisconnectError(msg)) {
        handledDisconnectRef.current = true;
        setDisconnectTipsModal(true);
        task?.pause();
      }
    };

    eventBus.addEventListener(EVENTS.COMMON_HARDWARE.REJECTED, listener);

    return () => {
      eventBus.removeEventListener(EVENTS.COMMON_HARDWARE.REJECTED, listener);
    };
  }, [task]);

  React.useEffect(() => {
    if (task.status !== 'active') {
      handledDisconnectRef.current = false;
      return;
    }

    if (status === 'DISCONNECTED' && !handledDisconnectRef.current) {
      handledDisconnectRef.current = true;
      eventBus.emit(EVENTS.COMMON_HARDWARE.REJECTED, 'DISCONNECTED');
    }
  }, [status, task.status]);

  const progress = {
    current: task.currentApprovalIndex + 1,
    total: task.totalApprovals,
  };

  return (
    <HardwareRevokeActionButton
      task={task}
      onDone={onDone}
      onStart={async () => {
        const isReady = await checkStatus();
        if (isReady) {
          task.start();
        } else {
          setDisconnectTipsModal(true);
        }
      }}
      icon={WALLET_BRAND_CONTENT.ONEKEY.icon}
      pressIcon={<OnekeyPressSVG className="mr-[8px]" />}
      labels={{
        start: t('page.approvals.revokeModal.revokeWithOneKey'),
        sended: t('page.approvals.revokeModal.oneKeySended', progress),
        signed: t('page.approvals.revokeModal.oneKeySigned', progress),
        sending: t('page.approvals.revokeModal.oneKeySending', progress),
      }}
      notice={{
        open: disconnectTipsModal,
        onClose: () => setDisconnectTipsModal(false),
        title: t('page.dashboard.hd.onekeyIsDisconnected'),
        size: 'fit-content',
        content: <OneKey isModalContent />,
      }}
    />
  );
};
