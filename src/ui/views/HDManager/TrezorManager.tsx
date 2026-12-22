import React from 'react';
import {
  ADVANCED_MODAL_CLASS_NAMES,
  AdvancedSettings,
  DEFAULT_SETTING_DATA,
  SettingData,
} from './AdvancedSettings';
import { HDPathType } from './HDPathTypeButton';
import { MainContainer } from './MainContainer';
import { HDManagerStateContext, sleep } from './utils';
import { isExpectedTrezorImportError } from './importErrors';
import { ReactComponent as RcSettingSVG } from 'ui/assets/setting-outline-cc.svg';
import { useAsyncRetry } from 'react-use';
import useModal from 'antd/es/modal/useModal';
import * as Sentry from '@sentry/browser';
import { useTranslation } from 'react-i18next';
import { Modal as CustomModal } from '@/ui/component';
import { useWallet } from '@/ui/utils';
import { HARDWARE_KEYRING_TYPES } from '@/constant';

interface Props {
  HDName?: string;
}

const TREZOR_TYPE = HARDWARE_KEYRING_TYPES.Trezor.type;

export const TrezorManager: React.FC<Props> = ({ HDName = 'Trezor' }) => {
  const wallet = useWallet();
  const [loading, setLoading] = React.useState(true);
  const {
    getCurrentAccounts,
    createTask,
    keyringId,
    setSelectedAccounts,
  } = React.useContext(HDManagerStateContext);
  const [visibleAdvanced, setVisibleAdvanced] = React.useState(false);
  const [setting, setSetting] = React.useState<SettingData>(
    DEFAULT_SETTING_DATA
  );
  const [firstFetchAccounts, setFirstFetchAccounts] = React.useState(false);
  const [preventLoading, setPreventLoading] = React.useState(false);

  const openAdvanced = React.useCallback(() => {
    if (loading) {
      return;
    }
    setVisibleAdvanced(true);
  }, [loading]);

  const fetchCurrentAccounts = React.useCallback(async () => {
    setLoading(true);
    await getCurrentAccounts();

    const type = await wallet.requestKeyring(
      TREZOR_TYPE,
      'getCurrentUsedHDPathType',
      keyringId
    );

    setSetting({
      ...setting,
      type,
    });
    setLoading(false);
  }, [getCurrentAccounts, keyringId, setting, wallet]);
  const fetchCurrentAccountsRetry = useAsyncRetry(fetchCurrentAccounts);

  const onConfirmAdvanced = React.useCallback(async (data: SettingData) => {
    setVisibleAdvanced(false);
    if (data.type) {
      await changeHDPathTask(data.type);
    }

    await createTask(() => getCurrentAccounts({ resetInitialAccounts: true }));
    setSelectedAccounts([]);
    setSetting(data);
  }, []);

  const changeHDPathTask = React.useCallback(
    async (type: HDPathType) => {
      await createTask(() =>
        wallet.requestKeyring(TREZOR_TYPE, 'setHDPathType', keyringId, type)
      );
    },
    [createTask, keyringId, wallet]
  );

  const [modal, contextHolder] = useModal();
  const { t } = useTranslation();

  React.useEffect(() => {
    if (fetchCurrentAccountsRetry.loading) {
      return;
    }
    const errMessage = fetchCurrentAccountsRetry.error?.message ?? '';
    if (!errMessage) {
      setFirstFetchAccounts(true);
      return;
    }

    // connect failed because previous connect is not closed
    if (/Manifest not set/.test(errMessage)) {
      sleep(1000).then(fetchCurrentAccountsRetry.retry);
    } else {
      setPreventLoading(true);
      console.error(fetchCurrentAccountsRetry.error);
      if (!isExpectedTrezorImportError(errMessage)) {
        Sentry.captureException(`TrezorManager: ${errMessage}`);
      }

      modal.error({
        content: t('page.newAddress.hd.trezor.message.disconnected', [HDName]),
        okText: t('global.refresh'),
        centered: true,
        onOk() {
          window.location.reload();
        },
      });
    }
  }, [fetchCurrentAccountsRetry.loading, fetchCurrentAccountsRetry.error]);

  return (
    <>
      <div className="toolbar">
        <div className="toolbar-item" onClick={openAdvanced}>
          <RcSettingSVG className="icon text-r-neutral-title1" />
          <span className="title">
            {t('page.newAddress.hd.advancedSettings')}
          </span>
        </div>
      </div>

      <MainContainer
        firstFetchAccounts={firstFetchAccounts}
        setting={setting}
        loading={loading}
        HDName={HDName}
        preventLoading={preventLoading}
      />

      <CustomModal
        destroyOnHidden
        className="AdvancedModal modal-support-darkmode"
        classNames={ADVANCED_MODAL_CLASS_NAMES}
        title={t('page.newAddress.hd.customAddressHdPath')}
        open={visibleAdvanced}
        centered
        width={840}
        footer={[]}
        onCancel={() => setVisibleAdvanced(false)}
      >
        <AdvancedSettings
          onConfirm={onConfirmAdvanced}
          initSettingData={setting}
        />
      </CustomModal>
      {contextHolder}
    </>
  );
};
