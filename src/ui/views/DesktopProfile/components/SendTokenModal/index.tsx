import { Modal, ModalProps } from 'antd';
import React, { useMemo } from 'react';
import SendToken from '../../../SendToken';
import WhitelistInput from '../../../WhitelistInput';
import { useSearchParams } from '@/ui/hooks/useSearchParams';
import { ModalCloseIcon } from '../TokenDetailModal';
import SelectToAddress from '@/ui/views/SelectToAddress';
import SendNFT from '@/ui/views/SendNFT';
import { DesktopSelectAccountList } from '@/ui/component/DesktopSelectAccountList';
import { PopupContainer } from '@/ui/hooks/usePopupContainer';

export const SendTokenModal: React.FC<ModalProps> = (props) => {
  const sendPageType = useSearchParams().sendPageType || 'sendToken';

  const SendPage = useMemo(() => {
    if (sendPageType === 'sendToken') {
      return <SendToken />;
    } else if (sendPageType === 'sendNft') {
      return <SendNFT />;
    } else if (sendPageType === 'selectToAddress') {
      return <SelectToAddress />;
    } else if (sendPageType === 'whitelistInput') {
      return <WhitelistInput />;
    }
    return <SendToken />;
  }, [sendPageType]);

  return (
    <Modal
      {...props}
      className="desktop-swap-token-modal modal-support-darkmode"
      width={400}
      title={null}
      styles={{
        body: { background: 'transparent', maxHeight: 'unset', padding: 0 },
        mask: {
          zIndex: 1000,
          backdropFilter: 'blur(8px)',
          backgroundColor: 'rgba(0, 0, 0, 0.3)',
        },
      }}
      mask={{ closable: true }}
      centered
      closeIcon={ModalCloseIcon}
      footer={null}
      zIndex={1000}
      destroyOnHidden
    >
      <PopupContainer>
        <div className="h-full w-full rounded-[20px] overflow-hidden">
          {SendPage}
        </div>
      </PopupContainer>
    </Modal>
  );
};
