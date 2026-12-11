import { Modal } from 'antd';
import { useTranslation } from 'react-i18next';
import React, { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { isSameAddress, useWallet } from '@/ui/utils';
import { AccountItem } from '@/ui/component/AccountSelector/AccountItem';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import './confirmPopup.css';
import { UI_TYPE } from '@/constant/ui';
import { useShallow } from 'zustand/react/shallow';

type NullFunction = () => void;
let cleanup: NullFunction | undefined;

export const useRepeatImportConfirm = () => {
  const wallet = useWallet();
  const { t } = useTranslation();
  const [modal, contextHolder] = Modal.useModal();
  const navigate = useNavigate();
  const location = useLocation();

  const { accountsList } = useRabbySelector(
    useShallow((s) => ({
      ...s.accountToDisplay,
    }))
  );
  const dispatch = useRabbyDispatch();

  useEffect(() => {
    dispatch.addressManagement.getHilightedAddressesAsync().then(() => {
      dispatch.accountToDisplay.getAllAccountsToDisplay();
    });
  }, [dispatch.accountToDisplay, dispatch.addressManagement]);
  const show = async ({ address, type }: { address: string; type: string }) => {
    const account = accountsList.find(
      (item) => isSameAddress(item.address, address) && item.type === type
    );

    if (cleanup) {
      cleanup();
    }

    if (account) {
      cleanup = modal.confirm({
        title: (
          <div>
            <div>{t('page.newAddress.privateKey.repeatImportTips.desc')}</div>
            <div>
              {t('page.newAddress.privateKey.repeatImportTips.question')}
            </div>
          </div>
        ),
        content: (
          <AccountItem
            address={address}
            type={account.type}
            brandName={account.type}
            balance={account.balance}
            className="confirm-address-item"
          />
        ),
        onOk: () => {
          wallet.changeAccount(account).then(() => {
            if (UI_TYPE.isDesktop) {
              navigate(location.pathname, { replace: true });
            } else {
              navigate('/dashboard');
            }
          });
        },
        okText: t('global.confirm'),
        cancelText: t('global.Cancel'),
        width: 360,
        centered: true,
        focusable: { autoFocusButton: null },
        className: 'confirm-modal',
      }).destroy;
    }
  };
  return {
    show,
    contextHolder,
  };
};
