import React from 'react';
import { useTranslation } from 'react-i18next';
import { EcologyContent } from '../../EcologyPopup/EcologyContent';
import { SlidePanel, useSlideIn } from './SlidePanel';

export const EcosystemBanner = ({ onClose }: { onClose(): void }) => {
  const { t } = useTranslation();
  const { show, hideThen } = useSlideIn();

  return (
    <SlidePanel
      show={show}
      title={t('page.dashboard.settings.features.ecosystem')}
      onBack={() => hideThen(onClose)}
      headerClassName="bg-neutral-bg1 sticky top-0"
      className="z-10"
    >
      <EcologyContent />
    </SlidePanel>
  );
};
