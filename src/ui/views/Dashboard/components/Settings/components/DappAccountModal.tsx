import React from 'react';
import { Button } from 'antd';
import { useTranslation } from 'react-i18next';
import { PageHeader } from 'ui/component';
import { useRabbyDispatch } from '@/ui/store';
import IconIntro from 'ui/assets/dashboard/dapp-account-intro.png';
import { SlidePanel, useSlideIn } from './SlidePanel';

export const DappAccountModal = ({ onClose }: { onClose(): void }) => {
  const { show, hideThen } = useSlideIn();
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();

  return (
    <SlidePanel show={show} className="flex flex-col">
      <PageHeader
        closeable
        onClose={() => hideThen(onClose)}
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
          onClick={() => {
            dispatch.preference.enableDappAccount(true);
            onClose();
          }}
        >
          {t('page.dashboard.settings.DappAccount.button')}
        </Button>
      </footer>
    </SlidePanel>
  );
};
