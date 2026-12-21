import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, message } from 'antd';
import { TransportWebUSB } from '@keystonehq/hw-transport-webusb';
import { StrayPage } from 'ui/component';
import { useWallet } from 'ui/utils';
import { HARDWARE_KEYRING_TYPES, WALLET_BRAND_TYPES } from 'consts';
import IconSuccess from 'ui/assets/success-large.svg';
import { LedgerHDPathType as HDPathType } from '@/ui/utils/ledger';
const KEYSTONE_TYPE = HARDWARE_KEYRING_TYPES.Keystone.type;
import './style.css';
import { useKeystoneUSBErrorCatcher } from '@/ui/utils/keystone';
import { getImKeyFirstImKeyDevice } from '@/ui/utils/imKey';
import { getOneKeyFirstOneKeyDevice } from '@/ui/utils/onekey';
import { withHardwareImportSelectAddressSource } from '@/ui/views/SelectAddress/route';
import { requestLedgerHIDPermission } from '@/ui/utils/ledger-dmk';

const RequestPermission = () => {
  const [showSuccess, setShowSuccess] = useState(false);
  // Every link to this page passes `type`.
  const [searchParams] = useSearchParams();
  const type = searchParams.get('type') ?? '';
  const from = searchParams.get('from');
  const { t } = useTranslation();
  const navigate = useNavigate();
  const wallet = useWallet();
  const needConfirm = ['ledger', 'keystone', 'imkey', 'onekey'].includes(type);
  const [loading, setLoading] = useState(false);
  const oneKeyRequest = useRef<AbortController | null>(null);
  const keystoneErrorCatcher = useKeystoneUSBErrorCatcher();
  const isReconnect = !!searchParams.get('reconnect');

  const PERMISSIONS = {
    camera: {
      title: t('page.newAddress.ledger.cameraPermissionTitle'),
      desc: [t('page.newAddress.ledger.cameraPermission1')],
    },
    ledger: {
      title: t('page.newAddress.ledger.allowRabbyPermissionsTitle'),
      desc: [t('page.newAddress.ledger.ledgerPermission1')],
      tip: t('page.newAddress.ledger.ledgerPermissionTip'),
    },
    imkey: {
      title: t('page.newAddress.ledger.allowRabbyPermissionsTitle'),
      desc: [t('page.newAddress.ledger.ledgerPermission1')],
      tip: t('page.newAddress.imkey.imkeyPermissionTip'),
    },
    keystone: {
      title: t('page.newAddress.keystone.allowRabbyPermissionsTitle'),
      desc: [t('page.newAddress.keystone.keystonePermission1')],
      tip: t('page.newAddress.keystone.keystonePermissionTip'),
    },
    onekey: {
      title: t('page.newAddress.onekey.allowRabbyPermissionsTitle'),
      desc: [t('page.newAddress.onekey.onekeyPermission1')],
      tip: t('page.newAddress.onekey.onekeyPermissionTip'),
    },
  };

  const init = async () => {
    if (type === 'camera') {
      navigator.mediaDevices.getUserMedia({ video: true }).then((stream) => {
        stream.getTracks().forEach((track) => {
          track.stop();
        });
        window.close();
      });
    }
    if (type === 'ledger') {
      const parent = window.opener;
      try {
        await requestLedgerHIDPermission();
        await wallet.authorizeLedgerHIDPermission();
        if (isReconnect) {
          wallet.activeFirstApproval();
          window.close();
          return;
        }

        if (from && from === 'approval') {
          setShowSuccess(true);
          return;
        }
        if (parent) {
          window.postMessage({ success: true }, '*');
        } else {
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
        }
      } catch (e) {
        if (parent) {
          window.postMessage({ success: false }, '*');
        }
      }
    }
    if (type === 'imkey') {
      try {
        await getImKeyFirstImKeyDevice();
        await wallet.authorizeImKeyHIDPermission();
        if (isReconnect) {
          wallet.activeFirstApproval();
          window.close();
          return;
        }

        if (from && from === 'approval') {
          setShowSuccess(true);
          return;
        }
        navigate(
          {
            pathname: '/import/select-address',
            search: withHardwareImportSelectAddressSource(
              `?hd=${HARDWARE_KEYRING_TYPES.ImKey.type}`
            ),
          },
          {
            state: {
              keyring: HARDWARE_KEYRING_TYPES.ImKey.type,
            },
          }
        );
      } catch (e) {
        console.error(e);
      }
    }
    if (type === 'keystone') {
      try {
        setLoading(true);
        await TransportWebUSB.requestPermission();

        if (isReconnect) {
          wallet.activeFirstApproval();
          window.close();
          return;
        }

        if (from && from === 'approval') {
          setShowSuccess(true);
          return;
        }

        await wallet.requestKeyring(KEYSTONE_TYPE, 'forgetDevice', null);

        const stashKeyringId = await wallet.initQRHardware(
          WALLET_BRAND_TYPES.KEYSTONE
        );

        await wallet.requestKeyring(
          KEYSTONE_TYPE,
          'getAddressesViaUSB',
          stashKeyringId,
          HDPathType.BIP44
        );

        let search = `?hd=${KEYSTONE_TYPE}&brand=${WALLET_BRAND_TYPES.KEYSTONE}`;
        if (stashKeyringId) {
          search += `&keyringId=${stashKeyringId}`;
        }

        navigate(
          {
            pathname: '/import/select-address',
            search: withHardwareImportSelectAddressSource(search),
          },
          {
            state: {
              keyring: KEYSTONE_TYPE,
              keyringId: stashKeyringId,
              brand: WALLET_BRAND_TYPES.KEYSTONE,
            },
          }
        );
      } catch (error) {
        keystoneErrorCatcher(error);
      } finally {
        setLoading(false);
      }
    }
    if (type === 'onekey') {
      if (oneKeyRequest.current) return;
      const request = new AbortController();
      oneKeyRequest.current = request;
      setLoading(true);
      try {
        await getOneKeyFirstOneKeyDevice();
        if (request.signal.aborted) return;
        await wallet.authorizeOneKeyHIDPermission();
        if (request.signal.aborted) return;
        if (isReconnect) {
          wallet.activeFirstApproval();
          window.close();
          return;
        }

        if (from && from === 'approval') {
          setShowSuccess(true);
          return;
        }
        navigate(
          {
            pathname: '/import/select-address',
            search: withHardwareImportSelectAddressSource(
              `?connectType=ONEKEY&hd=${HARDWARE_KEYRING_TYPES.Onekey.type}`
            ),
          },
          {
            state: {
              keyring: HARDWARE_KEYRING_TYPES.Onekey.type,
            },
          }
        );
      } catch (e) {
        if (!request.signal.aborted && e?.name !== 'NotFoundError') {
          message.error(
            e?.message || t('page.newAddress.hd.tooltip.connectError')
          );
        }
      } finally {
        if (!request.signal.aborted) setLoading(false);
        if (oneKeyRequest.current === request) oneKeyRequest.current = null;
      }
    }
  };

  const handleCancel = () => {
    if (window.opener) {
      window.postMessage({ success: false }, '*');
    } else {
      navigate(-1);
    }
  };

  useEffect(() => {
    !needConfirm && init();
    return () => oneKeyRequest.current?.abort();
  }, []);

  return (
    <StrayPage
      header={
        showSuccess
          ? undefined
          : {
              title: PERMISSIONS[type].title,
              center: true,
            }
      }
      spinning={loading}
      headerClassName="mb-28"
      className="request-permission-wrapper"
      backgroundClassName="bg-r-neutral-card-2"
    >
      {showSuccess ? (
        <div className="authorize-success">
          <img src={IconSuccess} className="icon icon-success" />
          <h1>{t('page.newAddress.ledger.permissionsAuthorized')}</h1>
          <p>
            {t('page.newAddress.ledger.nowYouCanReInitiateYourTransaction')}
          </p>
          <Button type="primary" size="large" onClick={() => window.close()}>
            {t('global.ok')}
          </Button>
        </div>
      ) : (
        <>
          <ul className="request-permission">
            {PERMISSIONS[type].desc.map((content, index) => {
              return <li key={index}>· {content}</li>;
            })}
          </ul>
          {PERMISSIONS[type].tip && (
            <p className="permission-tip">{PERMISSIONS[type].tip}</p>
          )}
          {needConfirm && (
            <div className="btn-footer">
              <Button type="primary" size="large" onClick={init}>
                {t('page.newAddress.ledger.allow')}
              </Button>
            </div>
          )}
        </>
      )}
    </StrayPage>
  );
};

export default RequestPermission;
