import React from 'react';
import { Button } from 'antd';
import { useTranslation } from 'react-i18next';
import { PageHeader } from 'ui/component';
import { useRabbyDispatch } from '@/ui/store';
import IconIntro from 'ui/assets/dashboard/dapp-account-intro.png';
import { useDelayedVisible } from '../hooks/useDelayedVisible';
import { SlidePanel } from './SlidePanel';

export const DappAccountModal = ({
  visible,
  onFinish,
  onCancel,
}: {
  visible: boolean;
  onFinish(): void;
  onCancel(): void;
}) => {
  const { isVisible, setIsVisible, hideThen } = useDelayedVisible(visible);
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();

  const handleSubmit = async () => {
    // Unlike cancel, confirming closes the panel right away instead of
    // waiting for the slide-out animation.
    setIsVisible(false);
    dispatch.preference.enableDappAccount(true);
    onFinish?.();
  };

  const handleCancel = () => {
    hideThen(onCancel);
  };

  return (
    <SlidePanel visible={visible} show={isVisible} className="flex flex-col">
      <PageHeader
        closeable
        onClose={handleCancel}
        className="pt-0 text-[16px] leading-[19px] mb-[20px]"
        closeCn={'top-[-1px]'}
      >
        {t('page.dashboard.settings.DappAccount.title')}
      </PageHeader>
      <div className="flex-1">
        <div className="text-r-neutral-body text-[13px] leading-[18px] text-center mb-[20px]">
          {t('page.dashboard.settings.DappAccount.desc')}
        </div>
        <img src={IconIntro} alt="" />
      </div>
      <footer>
        <Button
          type="primary"
          block
          className="h-[48px] rounded-[8px] text-[16px]"
          onClick={handleSubmit}
        >
          {t('page.dashboard.settings.DappAccount.button')}
        </Button>
      </footer>
    </SlidePanel>
  );
};
