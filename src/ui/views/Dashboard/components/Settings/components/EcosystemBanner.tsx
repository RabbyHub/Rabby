import React from 'react';
import { EcologyContent } from '../../EcologyPopup/EcologyContent';
import { PageHeader } from '@/ui/component';
import { useTranslation } from 'react-i18next';
import { useDelayedVisible } from '../hooks/useDelayedVisible';
import { SlidePanel } from './SlidePanel';

export const EcosystemBanner = ({
  isVisible: propIsVisible = false,
  onClose,
}: {
  isVisible?: boolean;
  onClose?: () => void;
}) => {
  const { t } = useTranslation();
  const { isVisible, hideThen } = useDelayedVisible(propIsVisible);

  // Slide out first and report closed afterwards, like the other settings
  // panels, so the parent can unmount it on close.
  const handleCancel = () => {
    hideThen(() => onClose?.());
  };

  return (
    <>
      <SlidePanel visible={propIsVisible} show={isVisible} className="z-10">
        <PageHeader
          forceShowBack
          onBack={handleCancel}
          className="bg-neutral-bg1 sticky top-0 pt-0 mb-[28px]"
        >
          {t('page.dashboard.settings.features.ecosystem')}
        </PageHeader>
        <EcologyContent />
      </SlidePanel>
    </>
  );
};
