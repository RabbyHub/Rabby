import { useSearchParams } from 'react-router';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from 'antd';
import { useWhitelistStore } from '@/ui/state/whitelist';
import AuthenticationModalPromise from 'ui/component/AuthenticationModal';
import { PageHeader } from 'ui/component';
import { isSameAddress, useAddressSource, useWallet } from 'ui/utils';
import { AddressBackup } from './AddressBackup';
import { AddressDelete } from './AddressDelete';
import { AddressInfo } from './AddressInfo';
import './style.css';
import clsx from 'clsx';
import { usePopupContainer } from '@/ui/hooks/usePopupContainer';

const AddressDetail: React.FC<{ isInModal?: boolean }> = ({ isInModal }) => {
  const { t } = useTranslation();
  const whitelist = useWhitelistStore((state) => state.whitelists);
  const wallet = useWallet();
  const [searchParams] = useSearchParams();
  const address = searchParams.get('address') ?? '';
  const type = searchParams.get('type') ?? '';
  const brandName = searchParams.get('brandName') ?? '';
  const byImport = searchParams.get('byImport');

  const { getContainer } = usePopupContainer();

  const source = useAddressSource({
    type,
    brandName,
    byImport: !!byImport,
    address,
  });

  const handleWhitelistChange = async (checked: boolean) => {
    if (!checked) {
      await wallet.removeWhitelist(address);
      const cexId = await wallet.getCexId(address);
      if (cexId) {
        await wallet.updateCexId(address, '');
      }
      return;
    }
    AuthenticationModalPromise({
      title: t('page.addressDetail.add-to-whitelist'),
      cancelText: t('global.Cancel'),
      wallet,
      containerClassName: 'whitelist-confirm-modal',
      getContainer,
      validationHandler: async (password) => {
        await wallet.addWhitelist(password, address);
      },
    }).catch(() => {
      // User cancelled authentication.
    });
  };

  if (!address) {
    return null;
  }

  return (
    <div
      className={clsx(
        'page-address-detail overflow-auto',
        isInModal ? 'min-h-0 h-[600px]' : ''
      )}
    >
      <PageHeader
        wrapperClassName="bg-r-neutral-bg-2"
        fixed
        canBack={!isInModal}
      >
        {t('page.addressDetail.address-detail')}
      </PageHeader>
      <AddressInfo
        address={address}
        type={type}
        brandName={brandName}
        source={source}
      ></AddressInfo>

      <div className="rabby-list">
        <div className="rabby-list-item">
          <div className="rabby-list-item-content">
            <div className="rabby-list-item-label">
              {t('page.addressDetail.add-to-whitelist')}
            </div>
            <Switch
              checked={!!whitelist.find((item) => isSameAddress(item, address))}
              onChange={handleWhitelistChange}
            />
          </div>
        </div>
      </div>

      <AddressBackup
        address={address}
        type={type}
        brandName={brandName}
      ></AddressBackup>
      <AddressDelete
        address={address}
        type={type}
        brandName={brandName}
        source={source}
      ></AddressDelete>
    </div>
  );
};

export default AddressDetail;
