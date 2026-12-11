import React from 'react';
import { Button, Modal } from 'antd';
import { useMemoizedFn } from 'ahooks';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { Location, useNavigate, useLocation } from 'react-router';

import { PageHeader } from '@/ui/component';
import { useSceneAccountInfo } from '@/ui/hooks/backgroundState/useAccount';
import {
  ApprovalSpenderItemToBeRevoked,
  AssetApprovalSpender,
} from '../ManageApprovals/hooks/useManageApprovalsPage';
import { findIndexRevokeList } from '../ManageApprovals/utils';
import { PerpsBlueBorderedButton } from '../Perps/components/BlueBorderedButton';
import { ListHeader } from './components/ListHeader';
import { ListItem } from './components/ListItem';
import {
  getBatchRevokeAccountMode,
  useBatchRevokeTask,
} from './hooks/useBatchRevokeTask';
import { RevokeActionButton } from './components/RevokeActionButton';
import { openInTab } from '@/ui/utils';
import { RcIconJumpBoldCC } from '@/ui/assets/dashboard';
import { useDocumentClass } from '@/ui/hooks/useDocumentClass';
import styles from './index.module.css';

export type BatchRevokePageState = {
  revokeList: ApprovalSpenderItemToBeRevoked[];
  dataSource: AssetApprovalSpender[];
};

export const ManageBatchRevokeApprovals: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation() as Location<BatchRevokePageState | undefined>;
  const { currentAccount } = useSceneAccountInfo();
  const allowNavigationRef = React.useRef(false);
  const batchRevokeState = location.state;
  const revokeList = React.useMemo(() => batchRevokeState?.revokeList ?? [], [
    batchRevokeState?.revokeList,
  ]);
  const dataSource = React.useMemo(() => batchRevokeState?.dataSource ?? [], [
    batchRevokeState?.dataSource,
  ]);
  const accountMode = React.useMemo(
    () => getBatchRevokeAccountMode(currentAccount?.type),
    [currentAccount?.type]
  );
  const filteredDataSource = React.useMemo(
    () =>
      dataSource.filter((record) => {
        return (
          findIndexRevokeList(revokeList, {
            item: record.$assetContract!,
            spenderHost: record.$assetToken!,
            assetApprovalSpender: record,
          }) > -1
        );
      }),
    [dataSource, revokeList]
  );
  const task = useBatchRevokeTask();

  useDocumentClass(styles.globalActive, !!batchRevokeState);

  React.useEffect(() => {
    if (!batchRevokeState) {
      navigate('/revoke-approvals', { replace: true });
    }
  }, [batchRevokeState, navigate]);

  const { status, init } = task;
  React.useEffect(() => {
    if (batchRevokeState && status === 'idle') {
      init(filteredDataSource, revokeList);
    }
  }, [batchRevokeState, filteredDataSource, revokeList, init, status]);

  const isPaused = task.status === 'paused';
  const processText = ` (${task.revokedApprovals}/${task.totalApprovals})`;

  const handleClose = React.useCallback(
    (needUpdate: boolean) => {
      if (needUpdate) {
        navigate('/revoke-approvals', { replace: true });
        return;
      }

      navigate(-1);
    },
    [navigate]
  );

  const handleCloseAttempt = useMemoizedFn(() => {
    const continueNavigation = () => {
      handleClose(task.status === 'completed');
    };

    if (task.status === 'idle' || task.status === 'completed') {
      continueNavigation();
      return;
    }

    task.pause();
    const modal = Modal.confirm({
      centered: true,
      width: 340,
      title: t('page.manageBatchApprovals.stopTheRevokeProcess'),
      content: (
        <div>
          <div className="text-[13px] leading-[16px] text-r-neutral-body mb-[36px]">
            {t(
              'page.manageBatchApprovals.leavingThisPageWillStopTheRevokeProcess'
            )}
          </div>
          <div className="flex items-center gap-[12px]">
            <PerpsBlueBorderedButton
              onClick={() => {
                modal.destroy();
              }}
              className="w-1/2 flex-1"
            >
              {t('global.Cancel')}
            </PerpsBlueBorderedButton>
            <Button
              type="primary"
              onClick={() => {
                modal.destroy();
                setTimeout(() => {
                  continueNavigation();
                }, 400);
              }}
              className="w-1/2 flex-1 h-[44px] text-[15px] leading-[18px] rounded-[8px]"
            >
              {t('global.Yes')}
            </Button>
          </div>
        </div>
      ),
      className: 'global-stop-revoke-modal',
    });
  });

  if (!batchRevokeState) {
    return null;
  }

  return (
    <>
      <div className="h-full bg-r-neutral-bg-2 px-[20px] flex flex-col">
        <PageHeader
          onBack={handleCloseAttempt}
          rightSlot={
            <div className="flex items-center gap-[16px] ">
              <div
                className="relative cursor-pointer text-r-neutral-title1 hover:text-r-blue-default hit-slop-8"
                onClick={() => {
                  openInTab('desktop.html#/desktop/manage-approvals');
                }}
              >
                <RcIconJumpBoldCC />
              </div>
            </div>
          }
        >
          {t('page.manageBatchApprovals.title')}
        </PageHeader>
        <div className="flex-1 min-h-0 overflow-auto pb-[20px]">
          <div className="mx-auto rounded-[8px] bg-r-neutral-card1 py-[8px]">
            <ListHeader />

            <div>
              {task.list.map((item, index) => (
                <React.Fragment key={`${item.id}-${index}`}>
                  <ListItem
                    item={item}
                    isPaused={isPaused}
                    onStillRevoke={(record) => {
                      task.addRevokeTask(record, 0, true);
                      task.continue();
                    }}
                  />
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>
        <footer
          className={clsx(
            'border-t border-[0.5px] border-rabby-neutral-line',
            'mx-[-20px] px-[20px] py-[14px]'
          )}
        >
          <RevokeActionButton
            task={task}
            onDone={() => {
              navigate('/revoke-approvals', { replace: true });
            }}
          />
        </footer>
      </div>
    </>
  );
};
