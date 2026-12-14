import { Modal, ModalProps } from 'antd';
import React from 'react';
import { useTranslation } from 'react-i18next';
import Receive from '../../../Receive';

export const ReceiveTokenModal: React.FC<ModalProps> = (props) => {
  const { t } = useTranslation();
  const { ...modalProps } = props;

  return (
    <Modal
      {...modalProps}
      width={400}
      title={null}
      className="modal-support-darkmode"
      styles={{
        body: {
          background: 'transparent',
          maxHeight: '600px',
          height: '600px',
          padding: 0,
        },
        mask: {
          zIndex: 1000,
          backdropFilter: 'blur(8px)',
          backgroundColor: 'rgba(0, 0, 0, 0.3)',
        },
      }}
      closable={false}
      mask={{ closable: true }}
      footer={null}
      zIndex={1000}
    >
      <Receive />
    </Modal>
  );
};
