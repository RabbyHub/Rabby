import React from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { StrayPageWithButton } from 'ui/component';
import { hasConnectedLedgerDevice } from '@/ui/utils';
import { HARDWARE_KEYRING_TYPES } from 'consts';
import { withHardwareImportSelectAddressSource } from '@/ui/views/SelectAddress/route';
import { isLedgerWebHIDSupported } from '@/ui/utils/ledger-dmk';

const LedgerConnect = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const isReconnect = !!searchParams.get('reconnect');

  const onSubmit = async () => {
    const supportWebHID = isLedgerWebHIDSupported();
    const hasConnectedLedger = await hasConnectedLedgerDevice();

    if (isReconnect) {
      navigate({
        pathname: '/request-permission',
        search: '?type=ledger&reconnect=1',
      });
      return;
    }

    if (!supportWebHID) {
      navigate(
        {
          pathname: '/import/select-address',
          search: withHardwareImportSelectAddressSource(
            `?hd=${HARDWARE_KEYRING_TYPES.Ledger.type}`
          ),
        },
        {
          state: {
            keyring: HARDWARE_KEYRING_TYPES.Ledger.type,
            isWebHID: false,
            ledgerLive: true,
          },
        }
      );
    } else {
      if (hasConnectedLedger) {
        navigate(
          {
            pathname: '/import/select-address',
            search: withHardwareImportSelectAddressSource(
              `?hd=${HARDWARE_KEYRING_TYPES.Ledger.type}`
            ),
          },
          {
            state: {
              keyring: HARDWARE_KEYRING_TYPES.Ledger.type,
              isWebHID: true,
              ledgerLive: false,
            },
          }
        );
      } else {
        navigate({ pathname: '/request-permission', search: '?type=ledger' });
      }
    }
  };

  return (
    <StrayPageWithButton
      header={{
        title: t('page.newAddress.ledger.title'),
        center: true,
      }}
      className="stray-page-wide ledger-page"
      backgroundClassName="bg-r-neutral-card2"
      headerClassName="mb-40 text-r-neutral-title1"
      onSubmit={onSubmit}
      hasBack={false}
      footerFixed={false}
    >
      <div className="w-[306px]">
        <ul className="list-decimal w-[180px] pl-[20px] m-auto text-r-neutral-title1 text-14 leading-[20px] mb-[50px]">
          <li className="text-r-neutral-body">
            {t('page.dashboard.hd.ledger.doc1')}
          </li>
          <li className="text-r-neutral-body">
            {t('page.dashboard.hd.ledger.doc2')}
          </li>
          <li className="text-r-neutral-body">
            {t('page.dashboard.hd.ledger.doc3')}
          </li>
        </ul>
        <img src="/images/ledger-plug.png" className="ledger-plug mb-[50px]" />
      </div>
    </StrayPageWithButton>
  );
};

export default LedgerConnect;
