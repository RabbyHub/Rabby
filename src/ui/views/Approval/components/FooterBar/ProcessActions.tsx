import { Button, Tooltip } from 'antd';
import React from 'react';
import { ActionsContainer, Props } from './ActionsContainer';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { GasLessAnimatedWrapper } from './GasLessComponents';
import { SIGN_BUTTON_TOOLTIP_ALIGN } from '@/ui/views/Approval/components/tooltipAlign';

export const ProcessActions: React.FC<Props> = ({
  onSubmit,
  onCancel,
  disabledProcess,
  tooltipContent,
  tooltipVisible,
  gasLess,
  gasLessThemeColor,
  isGasNotEnough,
  children,
}) => {
  const { t } = useTranslation();
  return (
    <ActionsContainer onCancel={onCancel}>
      <Tooltip
        classNames={{ root: 'rectangle sign-tx-forbidden-tooltip' }}
        align={SIGN_BUTTON_TOOLTIP_ALIGN}
        // below Popup / Modal (1000) so an open drawer covers the always-on tooltip
        zIndex={999}
        title={tooltipContent}
        open={tooltipVisible || (tooltipContent ? undefined : false)}
      >
        <GasLessAnimatedWrapper className="absolute left-0 right-0 w-[246px]">
          <Button
            disabled={disabledProcess}
            ghost
            className={clsx(
              gasLess && 'gasLess text-r-neutral-title2',
              gasLessThemeColor && 'gasLessConfig',
              !gasLess && 'text-r-blue-default',
              'border-r-blue-default',
              'hover:bg-r-blue-light-1 active:bg-r-neutral-black/10',
              'w-[246px] h-[48px]',
              'disabled:bg-transparent disabled:opacity-40 disabled:hover:bg-transparent',
              'rounded-[8px]',
              'before:content-none'
            )}
            style={
              gasLessThemeColor
                ? {
                    '--gas-theme-color': gasLessThemeColor,
                    '--gas-bg-color': isGasNotEnough
                      ? 'var(--r-blue-disable)'
                      : 'var(--r-blue-default, #7084ff)',
                  }
                : {}
            }
            onClick={onSubmit}
          >
            {children ? children : t('page.signFooterBar.beginSigning')}
          </Button>
        </GasLessAnimatedWrapper>
      </Tooltip>
    </ActionsContainer>
  );
};
