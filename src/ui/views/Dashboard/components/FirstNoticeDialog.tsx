import React from 'react';
import { Button, Modal } from 'antd';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import Close from '@/ui/assets/settings/update/close.svg';

export const FirstNoticeDialog = ({
  visible,
  version,
  updateContent,
  onClose,
}: {
  visible: boolean;
  version: string;
  updateContent: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      open={visible}
      title={
        <>
          <div className="first-notice-title">
            {t('page.dashboard.home.firstNotice.title')}
          </div>
          <div className="first-notice-version">V {version}</div>
        </>
      }
      className="first-notice"
      onCancel={onClose}
      centered
      width={360}
      closeIcon={<img src={Close} width={16} height={16} alt="" />}
      destroyOnHidden
      styles={{ mask: { background: 'rgba(0, 0, 0, 0.4)' } }}
      footer={
        <Button
          type="primary"
          className="first-notice-button"
          block
          onClick={onClose}
        >
          {t('page.dashboard.home.firstNotice.gotIt')}
        </Button>
      }
    >
      <div className="first-notice-notes">
        <ReactMarkdown>{updateContent}</ReactMarkdown>
      </div>
    </Modal>
  );
};
