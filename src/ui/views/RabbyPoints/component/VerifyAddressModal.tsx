import { Modal } from '@/ui/component';
import React from 'react';
import { Button } from 'antd';
import { useTranslation } from 'react-i18next';
import { useWallet } from '@/ui/utils';
import clsx from 'clsx';
import styles from './VerifyAddressModal.module.css';

export const ClaimRabbyVerifyModal = ({
  visible,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  return (
    <Modal
      className={styles.styledModal}
      classNames={{ container: styles.container, body: styles.body }}
      open={visible}
      title={null}
      onCancel={onCancel}
      destroyOnHidden
      closeIcon={null}
    >
      <Inner onCancel={onCancel} onConfirm={onConfirm} />
    </Modal>
  );
};

const Inner = ({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <div className="w-[360px] bg-r-neutral-bg-1 p-[20px] pb-[24px] rounded-[8px] leading-[normal]">
      <div className="text-r-neutral-title1 text-[20px] font-medium text-center">
        {t('page.rabbyPoints.referralCode.verifyAddressModal.verify-address')}
      </div>
      <div className="mt-[12px] text-[15px]  text-r-neutral-body">
        {t(
          'page.rabbyPoints.referralCode.verifyAddressModal.please-sign-this-text-message-to-verify-that-you-are-the-owner-of-this-address'
        )}
      </div>
      <div className="mt-[48px]  flex justify-center items-center gap-16">
        <Button
          ghost
          onClick={onCancel}
          className={clsx(
            'flex-1 h-[44px] text-[15px] font-medium border-r-blue-default text-r-blue-default',
            'hover:bg-r-blue-light-1 active:bg-r-neutral-black/10',
            'before:content-none'
          )}
        >
          {t('page.rabbyPoints.referralCode.verifyAddressModal.cancel')}
        </Button>
        <Button
          type="primary"
          className="flex-1 h-[44px] text-[15px] font-medium text-r-neutral-title2"
          onClick={onConfirm}
        >
          {t('page.rabbyPoints.referralCode.verifyAddressModal.sign')}
        </Button>
      </div>
    </div>
  );
};
