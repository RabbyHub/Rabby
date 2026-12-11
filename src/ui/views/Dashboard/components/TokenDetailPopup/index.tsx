import { TokenItem } from '@/background/service/openapi';
import { Popup } from '@/ui/component';
import React from 'react';
import TokenDetail from './TokenDetail';
import './style.css';
import { getUiType, isSameAddress, useWallet } from '@/ui/utils';
import { Account, Token } from '@/background/service/preference';
import { useRabbyDispatch } from 'ui/store';
import { useLocation, useSearchParams } from 'react-router';
import { DrawerProps } from 'antd';

const isDesktop = getUiType().isDesktop;

/** Keeps detail content intact until Popup's close animation finishes. */
const TokenDetailContent = React.memo(
  ({ children }: { visible?: boolean; children: React.ReactNode }) => (
    <>{children}</>
  ),
  (_previous, next) => !next.visible
);

interface TokenDetailProps {
  visible?: boolean;
  onClose?(): void;
  token?: TokenItem | null;
  variant?: 'add';
  canClickToken?: boolean;
  hideOperationButtons?: boolean;
  tipsFromTokenSelect?: string;
  account?: Account;
  getContainer?: DrawerProps['getContainer'];
}
export const TokenDetailPopup = ({
  token,
  visible,
  onClose,
  variant,
  canClickToken = true,
  hideOperationButtons = false,
  tipsFromTokenSelect,
  account,
  getContainer: getContainerProps,
}: TokenDetailProps) => {
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();
  const [isAdded, setIsAdded] = React.useState(false);

  const location = useLocation();
  const [searchParams] = useSearchParams();
  const action = searchParams.get('action');
  const isInDesktopActionModal =
    isDesktop &&
    (action === 'send' || action === 'swap' || action === 'bridge');
  const isInSendModal = action === 'send';
  const getContainer = isInDesktopActionModal
    ? isInSendModal
      ? '.js-rabby-popup-container'
      : '.js-rabby-desktop-swap-container'
    : getContainerProps;
  const isInSwap = location.pathname === '/dex-swap';
  const isInSend = location.pathname === '/send-token';
  const isBridge = location.pathname === '/bridge';

  const checkIsAdded = React.useCallback(async () => {
    if (!token) return;

    let list: Token[] = [];
    if (token.is_core) {
      list = await wallet.getBlockedToken();
    } else {
      list = await wallet.getCustomizedToken();
    }

    const isAdded = list.some(
      (item) =>
        isSameAddress(item.address, token.id) && item.chain === token.chain
    );
    setIsAdded(isAdded);
  }, [token, wallet]);

  React.useEffect(() => {
    checkIsAdded();
  }, [checkIsAdded]);

  const popupHeight = isInSend || isInSwap || isBridge ? 540 : 500;

  return (
    <Popup
      open={visible}
      closable={true}
      size={popupHeight}
      onClose={onClose}
      className="token-detail-popup"
      classNames={{
        body: 'token-detail-popup-body',
        section: 'token-detail-popup-section',
      }}
      push={false}
      getContainer={getContainer}
    >
      <TokenDetailContent visible={visible}>
        {token && (
          <TokenDetail
            account={account}
            token={token}
            popupHeight={popupHeight}
            variant={variant}
            isAdded={isAdded}
            onClose={onClose}
            canClickToken={canClickToken}
            hideOperationButtons={hideOperationButtons}
            tipsFromTokenSelect={tipsFromTokenSelect}
            getContainer={getContainer}
          />
        )}
      </TokenDetailContent>
    </Popup>
  );
};
