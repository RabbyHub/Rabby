import React, { useState } from 'react';
import { Button, message } from 'antd';
import type { DrawerProps } from 'antd';
import type { TokenItem } from '@/background/service/openapi';
import Popup from '@/ui/component/Popup';
import TokenWithChain from '@/ui/component/TokenWithChain';
import { useTranslation } from 'react-i18next';
import { useRemovedTokens } from '@/ui/hooks/useRemovedTokens';
import { usePopupContainer } from '@/ui/hooks/usePopupContainer';
import { getTokenSymbol } from '@/ui/utils/token';
import { ReactComponent as RcIconBack } from '@/ui/assets/icon-back-cc.svg';
import './style.css';

/** Confirms removal before saving the token to the shared removed-token list. */
export const RemoveTokenConfirmPopup = ({
  token,
  onClose,
  getContainer,
}: {
  token: TokenItem;
  onClose: () => void;
  getContainer?: DrawerProps['getContainer'];
}) => {
  const { t } = useTranslation();
  const { getContainer: fromModalContainer } = usePopupContainer();
  const addRemovedToken = useRemovedTokens((state) => state.addRemovedToken);
  const [removing, setRemoving] = useState(false);

  const handleClose = () => {
    if (!removing) onClose();
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      await addRemovedToken({ tokenId: token.id, chain: token.chain });
      onClose();
    } catch (error) {
      console.error('Remove token failed:', error);
      message.error(t('page.dashboard.tokenDetail.removed.removeFailed'));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Popup
      open
      size={490}
      title={t('page.dashboard.tokenDetail.removed.confirmTitle')}
      closable
      closeIcon={<RcIconBack className="block" />}
      onClose={handleClose}
      mask={{ closable: !removing }}
      keyboard={!removing}
      push={false}
      isSupportDarkMode
      className="remove-token-confirm-popup"
      classNames={{
        section: 'remove-token-confirm-popup-section',
        header: 'remove-token-confirm-popup-header',
        title: 'remove-token-confirm-popup-title',
        close: 'remove-token-confirm-popup-close',
        body: 'remove-token-confirm-popup-body',
      }}
      getContainer={getContainer ?? fromModalContainer}
    >
      <div className="remove-token-confirm-content flex-1 pt-8 px-20 pb-16">
        <div className="remove-token-confirm-description mb-16 text-r-neutral-body text-14 font-medium">
          <p className="m-0">
            · {t('page.dashboard.tokenDetail.removed.portfolioNotice')}
          </p>
          <p className="m-0">
            · {t('page.dashboard.tokenDetail.removed.restoreNotice')}
          </p>
        </div>
        <div className="remove-token-confirm-token flex items-center gap-[11.058px] h-[72px] py-16 px-24 border border-r-neutral-line rounded-[8px] bg-r-neutral-bg-1">
          <TokenWithChain
            className="shrink-0"
            token={token}
            width="40px"
            height="40px"
            chainSize={23.333}
            chainClassName="top-auto left-[20px] right-auto bottom-[-3.333px]"
          />
          <span className="remove-token-confirm-symbol truncate text-r-neutral-title-1 text-[16px] font-medium leading-[20px]">
            {getTokenSymbol(token)}
          </span>
        </div>
      </div>
      <div className="remove-token-confirm-buttons flex shrink-0 gap-12 p-20">
        <Button
          type="primary"
          ghost
          className="border-r-blue-default text-r-blue-default"
          classNames={{ root: 'remove-token-confirm-btn' }}
          disabled={removing}
          onClick={handleClose}
        >
          {t('global.Cancel')}
        </Button>
        <Button
          type="primary"
          danger
          classNames={{ root: 'remove-token-confirm-btn' }}
          loading={removing}
          onClick={handleRemove}
        >
          {t('page.dashboard.tokenDetail.removed.remove')}
        </Button>
      </div>
    </Popup>
  );
};
