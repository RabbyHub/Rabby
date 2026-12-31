import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { LimitOrderType } from '../../../types';
import { PerpsDropdown, PERPS_DROPDOWN_TRIGGER_CLASS } from './PerpsDropdown';
import { ReactComponent as RcIconArrowDownCC } from '@/ui/assets/perps/icon-arrow-down.svg';

interface LimitOrderTypeSelectorProps {
  value: LimitOrderType;
  onChange: (value: LimitOrderType) => void;
}

const OPTIONS = [
  { label: 'GTC', value: 'Gtc' as LimitOrderType, titleKey: 'Gtc' },
  { label: 'IOC', value: 'Ioc' as LimitOrderType, titleKey: 'Ioc' },
  { label: 'ALO', value: 'Alo' as LimitOrderType, titleKey: 'Alo' },
];

export const LimitOrderTypeSelector: React.FC<LimitOrderTypeSelectorProps> = ({
  value,
  onChange,
}) => {
  const { t } = useTranslation();

  const options = OPTIONS.map((opt) => ({
    key: opt.value,
    label: opt.label,
    title: t(
      `page.perpsPro.tradingPanel.limitOrderTypeOptions.${opt.titleKey}`
    ), // for hover tooltip
  }));

  return (
    <div
      className={cn(
        'flex items-center gap-[3px] text-term-caption-1 text-term-text-foot'
      )}
    >
      TIF
      <PerpsDropdown
        options={options}
        onSelect={(key) => onChange(key as LimitOrderType)}
      >
        <button className={PERPS_DROPDOWN_TRIGGER_CLASS}>
          {OPTIONS.find((opt) => opt.value === value)?.label}
          <RcIconArrowDownCC
            viewBox="0 0 12 12"
            className="shrink-0 w-[14px] h-[14px] text-term-text-foot"
          />
        </button>
      </PerpsDropdown>
    </div>
  );
};
