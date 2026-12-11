import React from 'react';
import { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import { Popup } from '@/ui/component';
import { ReactComponent as EmptySVG } from '@/ui/assets/dashboard/empty.svg';
import { TokenTable } from './TokenTable';
import { useTranslation } from 'react-i18next';
import { Button } from 'antd';

interface TokenButtonPopupProps {
  visible?: boolean;
  onClose?: () => void;
  label: string;
  onClickButton?: () => void;
  tokens?: AbstractPortfolioToken[];
  onClickLink?: () => void;
  linkText?: string;
  buttonText?: string;
  modalTitle?: string;
  description?: string;
  hiddenSubTitle?: boolean;
}

export function SpecialTokenListPopup({
  visible,
  onClose,
  label,
  tokens,
  onClickLink,
  linkText,
  onClickButton,
  buttonText,
  description,
  hiddenSubTitle,
}: TokenButtonPopupProps) {
  const { t } = useTranslation();
  const len = tokens?.length ?? 0;

  return (
    <Popup
      height={494}
      visible={visible}
      closable
      push={false}
      isNew
      onClose={onClose}
      title={`${len} ${label}`}
      isSupportDarkMode
    >
      {!hiddenSubTitle && (
        <div className="text-r-neutral-foot text-13 mb-[20px] text-center -m-8">
          {t('page.dashboard.assets.tokenButton.subTitle')}
        </div>
      )}
      <TokenTable
        list={tokens}
        EmptyComponent={
          <div className="space-y-24 text-13 text-center mt-[100px]">
            <EmptySVG className="w-[52px] h-[52px] m-auto" />
            <div className="text-r-neutral-body">{description}</div>
            {linkText && (
              <div
                onClick={onClickLink}
                className="text-r-blue-default underline cursor-pointer"
              >
                {linkText}
              </div>
            )}
            {buttonText && (
              <Button
                onClick={onClickButton}
                type="primary"
                className="w-[200px] h-[44px]"
              >
                {buttonText}
              </Button>
            )}
          </div>
        }
      />
    </Popup>
  );
}
