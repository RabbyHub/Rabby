import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';

export interface Props {
  onResend: () => void;
  className?: string;
}

export const FooterResend: React.FC<Props> = ({ onResend, className }) => {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        'text-[15px] underline text-r-neutral-body',
        'cursor-pointer',
        'mb-24',
        className
      )}
      onClick={onResend}
    >
      {t('page.signFooterBar.resend')}
    </div>
  );
};
