import { Empty, Modal, PageHeader, Popup } from '@/ui/component';
import { Button, message } from 'antd';
import { ConnectedSite } from 'background/service/permission';
import React, { useEffect, useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { openInTab } from 'ui/utils';
import ConnectionList from './ConnectionList';
import './style.css';
import clsx from 'clsx';
import { SvgIconCross } from '@/ui/assets';
import { usePermissionStore } from '@/ui/state/permission';
import { SlidePanel, useSlideIn } from '../Settings/components/SlidePanel';

const PlainPanel = ({
  className,
  children,
}: {
  show: boolean;
  className?: string;
  children?: React.ReactNode;
}) => <div className={className}>{children}</div>;

interface RecentConnectionsProps {
  onClose?(): void;
  canBack?: boolean;
}

const RecentConnections = ({ onClose, canBack }: RecentConnectionsProps) => {
  const { t } = useTranslation();
  const {
    websites: connections,
    getWebsites,
    removeWebsite,
    pinWebsite,
    unpinWebsite,
    clearAll,
  } = usePermissionStore();

  const list = useMemo(() => {
    return [...connections].sort((a, b) => (a.order || 0) - (b.order || 0));
  }, [connections]);

  const pinnedList = useMemo(() => {
    return connections
      .filter((item) => item && item.isTop)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  }, [connections]);

  const recentList = useMemo(() => {
    return connections.filter((item) => item && !item.isTop);
  }, [connections]);

  const handleClick = (connection: ConnectedSite) => {
    openInTab(connection.origin);
  };

  const handlePinChange = (item: ConnectedSite) => {
    if (item.isTop) {
      void unpinWebsite(item.origin);
    } else {
      void pinWebsite(item.origin);
    }
  };
  const handleRemove = async (origin: string) => {
    await removeWebsite(origin);
    message.success({
      icon: <i />,
      content: (
        <span className="text-white">
          {t('page.dashboard.recentConnection.disconnected')}
        </span>
      ),
    });
  };

  const removeAll = async () => {
    try {
      await clearAll();
    } catch (e) {
      console.error(e);
    }
    message.success({
      icon: <i />,
      content: (
        <span className="text-white">
          {t('page.dashboard.recentConnection.disconnected')}
        </span>
      ),
    });
  };

  const handleRemoveAll = async () => {
    Modal.info({
      className: 'recent-connections-confirm-modal',
      centered: true,
      closable: true,
      okText: t('global.Confirm'),
      width: 360,
      onOk: removeAll,
      focusable: { autoFocusButton: null },
      closeIcon: (
        <SvgIconCross className="w-14 fill-current text-r-neutral-body" />
      ),
      content: (
        <div>
          <div className="title">
            <Trans
              count={recentList.length}
              i18nKey="page.dashboard.recentConnection.disconnectRecentlyUsed.title"
            ></Trans>
          </div>
        </div>
      ),
    });
  };

  useEffect(() => {
    void getWebsites();
  }, [getWebsites]);
  const { show, hideThen } = useSlideIn();

  const handleCancel = () => {
    hideThen(() => onClose?.());
  };

  const Panel = canBack ? SlidePanel : PlainPanel;

  return (
    <Panel
      show={show}
      className="recent-connections-popup h-full flex flex-col pb-0"
    >
      <PageHeader
        canBack={canBack}
        forceShowBack={canBack}
        onBack={handleCancel}
        className={clsx(
          'bg-r-neutral-bg1 sticky top-0 z-10 mb-0',
          canBack ? 'pt-0 mb-[16px]' : 'pb-[16px]'
        )}
      >
        {t('page.dashboard.recentConnection.title')}
      </PageHeader>
      {list?.length ? (
        <>
          <div className="mx-[-20px] px-[20px] flex-1 min-h-0 overflow-auto">
            <ConnectionList
              onRemove={handleRemove}
              onClick={handleClick}
              onPin={handlePinChange}
              data={pinnedList}
            ></ConnectionList>
            <ConnectionList
              onRemove={handleRemove}
              onClick={handleClick}
              onPin={handlePinChange}
              data={recentList}
            ></ConnectionList>
          </div>
          <footer
            className={clsx(
              'mx-[-20px] z-10 bottom-0 left-0 right-0 bg-r-neutral-bg1',
              'border-t-[0.5px] border-t-solid border-t-rabby-neutral-line px-[20px]',
              'py-[16px]'
            )}
          >
            <Button
              ghost
              block
              className="btn-disconnect-all"
              onClick={handleRemoveAll}
            >
              {t('page.dashboard.recentConnection.disconnectAll')}
            </Button>
          </footer>
        </>
      ) : (
        <div className="list-empty mb-[-24px] rounded-b-none">
          <Empty
            desc={t('page.dashboard.recentConnection.noConnectedDapps')}
            className="pt-[68px] pb-[181px]"
          ></Empty>
        </div>
      )}
    </Panel>
  );
};

export const RecentConnectionsPopup = ({
  visible,
  onClose,
}: {
  visible?: boolean;
  onClose?(): void;
}) => {
  return (
    <Popup
      open={visible}
      onClose={onClose}
      size={488}
      styles={{ body: { height: '100%', padding: '0 20px 0 20px' } }}
      destroyOnHidden
      className="settings-popup-wrapper"
      isSupportDarkMode
    >
      <RecentConnections onClose={onClose} canBack={false} />
    </Popup>
  );
};
export default RecentConnections;
