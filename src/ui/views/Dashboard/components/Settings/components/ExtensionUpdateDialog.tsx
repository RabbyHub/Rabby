import React from 'react';
import { Modal } from 'antd';
import { ExtensionUpdateCard } from './ExtensionUpdateCard';
import styles from './ExtensionUpdateDialog.module.css';

export const ExtensionUpdateDialog = ({
  visible,
  version,
  changelog,
  onClose,
  onUpdate,
}: {
  visible: boolean;
  version: string;
  changelog: string;
  onClose: () => void;
  onUpdate: () => Promise<void>;
}) => (
  <Modal
    open={visible}
    onCancel={onClose}
    centered
    width={360}
    footer={null}
    closable={false}
    destroyOnHidden
    mask={{ closable: true }}
    styles={{ mask: { background: 'rgba(0, 0, 0, 0.4)' } }}
    className={styles.dialog}
  >
    <div className="flex flex-col overflow-auto bg-r-neutral-bg-1">
      <ExtensionUpdateCard
        version={version}
        changelog={changelog}
        onUpdate={onUpdate}
        onClose={onClose}
        variant="dialog"
      />
    </div>
  </Modal>
);
