import { TokenDetailPopup } from '@/ui/views/Dashboard/components/TokenDetailPopup';
import { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { getTokenSymbol } from 'ui/utils/token';
import clsx from 'clsx';
import React from 'react';
import NFTModal from '@/ui/views/Dashboard/components/NFT/NFTModal';
import { Modal } from 'antd';
import { useTranslation } from 'react-i18next';
import { TokenDetailModal } from '../TokenDetailModal';

export interface Props {
  token: TokenItem;
  isNft?: boolean;
  canClickToken?: boolean;
  onClose?: () => void;
  textClassName?: string;
}

export const DesktopTokenLabel: React.FC<Props> = ({
  token,
  isNft,
  canClickToken = true,
  onClose,
  textClassName,
}) => {
  const [visible, setVisible] = React.useState(false);
  const { t } = useTranslation();
  const symbol = getTokenSymbol(token);
  const name = isNft
    ? token?.name ||
      (symbol ? `${symbol} ${token?.inner_id}` : t('global.unknownNFT'))
    : symbol;

  return (
    <>
      <span
        onClick={() => {
          if (!canClickToken) return;
          setVisible(true);
        }}
        className={clsx(
          'ml-2',
          'truncate',
          {
            'cursor-pointer': canClickToken,
          },
          textClassName
        )}
      >
        {name}
      </span>
      {isNft ? (
        <Modal
          open={visible}
          centered
          width={336}
          cancelText={null}
          closable={false}
          okText={null}
          footer={null}
          className="nft-modal"
          styles={{
            mask: {
              backgroundColor: 'rgba(0, 0, 0, 0.6)',
            },
          }}
          onCancel={() => setVisible(false)}
        >
          <NFTModal
            onClose={() => {
              setVisible(false);
              onClose?.();
            }}
            data={token as any}
          />
        </Modal>
      ) : (
        <TokenDetailModal
          visible={visible}
          onClose={() => {
            setVisible(false);
            onClose?.();
          }}
          token={token}
        />
      )}
    </>
  );
};
