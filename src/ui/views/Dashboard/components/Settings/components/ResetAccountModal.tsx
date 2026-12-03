import React, { useState } from 'react';
import { Button, message } from 'antd';
import { useTranslation } from 'react-i18next';
import { Checkbox, PageHeader } from 'ui/component';
import { useWallet } from 'ui/utils';
import { cn } from '@/ui/utils/cn';
import IconSuccess from 'ui/assets/success.svg';
import { ReactComponent as RcIconWarning } from 'ui/assets/warning-cc.svg';
import { useDelayedVisible } from '../hooks/useDelayedVisible';
import { SlidePanel } from './SlidePanel';

const CONTENT_CLASS_NAME =
  'text-14 leading-[20px] text-r-neutral-body whitespace-pre-wrap';

export const ResetAccountModal = ({
  visible,
  onFinish,
  onCancel,
}: {
  visible: boolean;
  onFinish(): void;
  onCancel(): void;
}) => {
  const { isVisible, hideThen } = useDelayedVisible(visible);
  const [clearNonce, setClearNonce] = useState(false);
  const wallet = useWallet();
  const { t } = useTranslation();

  const handleCancel = () => {
    setClearNonce(false);
    hideThen(onCancel);
  };

  const handleResetAccount = async () => {
    const currentAddress = (await wallet.getCurrentAccount())?.address || '';
    await wallet.clearAddressPendingTransactions(currentAddress);
    if (clearNonce) {
      await wallet.clearAddressTransactions(currentAddress);
    }
    message.success({
      icon: <img src={IconSuccess} className="icon icon-success" />,
      content: t('page.dashboard.settings.pendingTransactionCleared'),
      duration: 1,
    });
    hideThen(onFinish);
  };

  return (
    <SlidePanel visible={visible} show={isVisible}>
      <PageHeader
        forceShowBack
        onBack={handleCancel}
        className="pt-0 mb-[28px]"
      >
        {t('page.dashboard.settings.clearPending')}
      </PageHeader>
      <div>
        <p className={cn(CONTENT_CLASS_NAME, 'mb-16')}>
          {t('page.dashboard.settings.clearPendingTip1')}
        </p>
        <p className={CONTENT_CLASS_NAME}>
          {t('page.dashboard.settings.clearPendingTip2')}
        </p>
        <div className="flex items-start gap-[4px] p-[10px] bg-r-red-light rounded-[6px] mt-[20px]">
          <div className="text-r-red-default pt-[2px]">
            <RcIconWarning />
          </div>
          <div className="text-r-red-default text-[13px] leading-[16px] font-medium">
            {t('page.dashboard.settings.clearPendingWarningTip')}
          </div>
        </div>
        <div className="flex flex-col mt-auto popup-footer px-20 bottom-18">
          <div className="absolute left-0 top-[40px] w-full h-0 border-solid border-t-[0.5px] border-rabby-neutral-line"></div>
          <div className="flex justify-center mb-[38px]">
            <Checkbox
              checked={clearNonce}
              unCheckBackground="transparent"
              checkIcon={
                clearNonce ? undefined : (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                  >
                    <path
                      d="M7.97578 13.7748C11.179 13.7748 13.7758 11.1781 13.7758 7.9748C13.7758 4.77155 11.179 2.1748 7.97578 2.1748C4.77253 2.1748 2.17578 4.77155 2.17578 7.9748C2.17578 11.1781 4.77253 13.7748 7.97578 13.7748Z"
                      stroke="var(--r-neutral-body)"
                      stroke-width="0.90625"
                      stroke-miterlimit="10"
                    />
                  </svg>
                )
              }
              onChange={setClearNonce}
            >
              <span className="text-13 text-r-neutral-body">
                {t('page.dashboard.settings.clearPendingCheckbox')}
              </span>
            </Checkbox>
          </div>

          <Button
            type="primary"
            size="large"
            block
            onClick={handleResetAccount}
          >
            {t('global.confirm')}
          </Button>
        </div>
      </div>
    </SlidePanel>
  );
};
