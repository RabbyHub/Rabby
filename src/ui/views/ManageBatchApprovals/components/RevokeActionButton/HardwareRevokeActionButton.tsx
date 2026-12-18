import { Button } from 'antd';
import clsx from 'clsx';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Popup } from '@/ui/component';
import { CommonAccount } from '@/ui/views/Approval/components/FooterBar/CommonAccount';
import { Dots } from '@/ui/views/Approval/components/Popup/Dots';
import { BatchRevokeTaskType } from '../../hooks/useBatchRevokeTask';

export const HardwareRevokeActionButton: React.FC<{
  task: BatchRevokeTaskType;
  onDone?: () => void;
  onStart: () => void;
  icon: string;
  pressIcon: React.ReactNode;
  labels: {
    start: string;
    sended: string;
    signed: string;
    sending: string;
  };
  notice: {
    open: boolean;
    onClose: () => void;
    title: string;
    size: number | 'fit-content';
    content: React.ReactNode;
  };
}> = ({ task, onDone, onStart, icon, pressIcon, labels, notice }) => {
  const { t } = useTranslation();

  return (
    <>
      <Popup
        size={notice.size}
        open={notice.open}
        closable
        onCancel={notice.onClose}
        title={notice.title}
        styles={{
          mask: {
            backgroundColor: 'transparent',
          },
        }}
        push={false}
      >
        {notice.content}
      </Popup>
      <div className="flex justify-center flex-col items-center">
        {task.status === 'idle' && (
          <Button
            type="primary"
            className="h-[44px] rounded-[8px] text-[15px] leading-[18px]"
            onClick={onStart}
            block
          >
            <CommonAccount icon={icon} className="items-center justify-center">
              <span>
                {labels.start} ({task.currentApprovalIndex + 1}/
                {task.totalApprovals})
              </span>
            </CommonAccount>
          </Button>
        )}

        {task.status === 'completed' && (
          <Button
            type="primary"
            block
            className="h-[44px] rounded-[8px] text-[15px] leading-[18px]"
            onClick={onDone}
          >
            {t('page.approvals.revokeModal.done')}
          </Button>
        )}

        {task.status === 'paused' && (
          <Button
            type="primary"
            block
            className="h-[44px] rounded-[8px] text-[15px] leading-[18px]"
            onClick={task.continue}
          >
            {t('page.approvals.revokeModal.resume')}
          </Button>
        )}
      </div>

      <Popup
        size={72}
        open={task.status === 'active'}
        styles={{
          mask: {
            backgroundColor: 'transparent',
          },
          body: {
            padding: 0,
          },
        }}
        push={false}
        onCancel={() => {
          task.pause();
        }}
      >
        {task.status === 'active' && (
          <div className="">
            {task.txStatus === 'sended' ? (
              <div
                className={clsx(
                  'flex items-center justify-center',
                  'px-[20px] py-[20px] rounded-t-[16px] bg-r-blue-default',
                  'text-r-neutral-title2'
                )}
              >
                {pressIcon}
                <span className="text-[13px] leading-[16px] font-medium">
                  {labels.sended}
                </span>
                <Dots />
              </div>
            ) : task.txStatus === 'signed' ? (
              <div
                className={clsx(
                  'flex items-center justify-center rounded-t-[16px]',
                  'h-[72px] bg-r-neutral-bg-1',
                  'text-[15px] leading-[18px] font-medium text-r-neutral-title-1'
                )}
              >
                <span>{labels.signed}</span>
                <Dots />
              </div>
            ) : (
              <div
                className={clsx(
                  'flex items-center justify-center rounded-t-[16px]',
                  'h-[72px] bg-r-neutral-bg-1',
                  'text-[15px] leading-[18px] font-medium text-r-neutral-title-1'
                )}
              >
                <span>{labels.sending}</span>
                <Dots />
              </div>
            )}
          </div>
        )}
      </Popup>
    </>
  );
};
