import React from 'react';
import { useTranslation } from 'react-i18next';
import { WALLET_BRAND_CONTENT } from '@/constant';
import { ReactComponent as LedgerPressSVG } from '@/ui/assets/ledger/press.svg';
import { Ledger } from '@/ui/views/CommonPopup/Ledger';
import { BatchRevokeTaskType } from '../../hooks/useBatchRevokeTask';
import { useLedgerRevokeRecovery } from '../../hooks/useLedgerRevokeRecovery';
import { HardwareRevokeActionButton } from './HardwareRevokeActionButton';

export const RevokeActionLedgerButton: React.FC<{
  task: BatchRevokeTaskType;
  onDone?: () => void;
}> = ({ task, onDone }) => {
  const { t } = useTranslation();
  const [
    visibleLedgerConnectModal,
    setVisibleLedgerConnectModal,
  ] = useLedgerRevokeRecovery(task);
  const progress = {
    current: task.currentApprovalIndex + 1,
    total: task.totalApprovals,
  };

  return (
    <HardwareRevokeActionButton
      task={task}
      onDone={onDone}
      onStart={task.start}
      icon={WALLET_BRAND_CONTENT.LEDGER.icon}
      pressIcon={
        <LedgerPressSVG
          viewBox="0 0 110 44"
          className="w-[80px] h-[32px] mr-[8px]"
        />
      }
      labels={{
        start: t('page.approvals.revokeModal.revokeWithLedger'),
        sended: t('page.approvals.revokeModal.ledgerSended', progress),
        signed: t('page.approvals.revokeModal.ledgerSigned', progress),
        sending: t('page.approvals.revokeModal.ledgerSending', progress),
      }}
      notice={{
        open: visibleLedgerConnectModal,
        onClose: () => setVisibleLedgerConnectModal(false),
        title: t('page.dashboard.hd.ledgerIsDisconnected'),
        size: 320,
        content: <Ledger isModalContent />,
      }}
    />
  );
};
