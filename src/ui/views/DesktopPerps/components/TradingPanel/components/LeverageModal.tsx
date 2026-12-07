import React from 'react';
import { Button, message, Modal } from 'antd';
import { useTranslation } from 'react-i18next';
import { DesktopPerpsSlider } from '../../DesktopPerpsSlider';
import clsx from 'clsx';
import { SvgIconCross } from 'ui/assets';
import { LeverageInput } from './LeverageInput';

interface LeverageModalProps {
  visible: boolean;
  currentLeverage: number;
  maxLeverage: number;
  coinSymbol?: string;
  onConfirm: (leverage: number) => Promise<void>;
  onCancel: () => void;
  // When provided, the modal is absolutely positioned (anchored below a
  // trigger) instead of screen-centred. The mask stays unchanged.
  positionStyle?: React.CSSProperties;
}

export const LeverageModal: React.FC<LeverageModalProps> = ({
  visible,
  currentLeverage,
  maxLeverage,
  coinSymbol = 'ETH',
  onConfirm,
  onCancel,
  positionStyle,
}) => {
  const [isConfirming, setIsConfirming] = React.useState(false);
  const { t } = useTranslation();
  const [selectedLeverage, setLeverage] = React.useState<number | undefined>(
    currentLeverage
  );
  const leverage = selectedLeverage || 1;
  const [error, setError] = React.useState<string>('');

  React.useEffect(() => {
    if (visible) {
      setLeverage(currentLeverage);
      setError('');
    }
  }, [visible, currentLeverage]);

  const handleConfirm = async () => {
    try {
      if (isConfirming) return;
      if (leverage >= 1 && leverage <= maxLeverage) {
        setIsConfirming(true);
        await onConfirm(Math.round(leverage));
        setIsConfirming(false);
      }
    } catch (e) {
      console.error('Failed to change leverage:', e);
    } finally {
      setIsConfirming(false);
    }
  };

  const leverageRangeValidation = React.useMemo(() => {
    if (selectedLeverage == null || Number.isNaN(+selectedLeverage)) {
      return {
        error: true,
        errorMessage: t('page.perps.leverageRangeMinError', {
          min: 1,
        }),
      };
    }
    if (selectedLeverage > maxLeverage) {
      return {
        error: true,
        errorMessage: t('page.perps.leverageRangeMaxError', {
          max: maxLeverage,
        }),
      };
    }

    if (selectedLeverage < 1) {
      return {
        error: true,
        errorMessage: t('page.perps.leverageRangeMinError', {
          min: 1,
        }),
      };
    }
    return { error: false, errorMessage: '' };
  }, [selectedLeverage, maxLeverage, t]);

  return (
    <Modal
      open={visible}
      onCancel={onCancel}
      footer={null}
      width={400}
      centered={!positionStyle}
      style={positionStyle}
      styles={{
        body: {
          padding: 0,
        },
        mask: {
          zIndex: 1000,
          backgroundColor: 'rgba(0, 0, 0, 0.3)',
        },
      }}
      closeIcon={
        <SvgIconCross className="w-14 fill-current text-rb-neutral-body" />
      }
      destroyOnHidden
      className="modal-support-darkmode desktop-perps-modal-surface desktop-perps-margin-mode-modal"
      classNames={{
        container: 'desktop-perps-modal-surface-container',
        close: 'desktop-perps-modal-surface-close',
      }}
    >
      <div className="bg-rb-neutral-bg-0 flex flex-col h-full">
        <div className="px-20 pt-16 flex-1 pb-24">
          {/* Title */}
          <h3 className="text-[16px] font-medium text-rb-neutral-title-1 text-start mb-16">
            {t('page.perpsPro.leverage.title')}
          </h3>

          <LeverageInput
            title={t('page.perps.leverage')}
            value={selectedLeverage}
            onChange={setLeverage}
            min={1}
            max={maxLeverage}
            step={1}
            errorMessage={
              leverageRangeValidation.error &&
              leverageRangeValidation.errorMessage
                ? leverageRangeValidation.errorMessage
                : undefined
            }
          />
        </div>
        <div className={clsx('px-20 pb-16')}>
          <Button
            loading={isConfirming}
            onClick={handleConfirm}
            disabled={leverageRangeValidation.error || isConfirming}
            size="large"
            type="primary"
            className={clsx(
              'w-full h-[44px] rounded-[8px] text-[14px] font-medium'
            )}
          >
            {t('page.perpsPro.marginMode.confirm')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
