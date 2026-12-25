import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import IconMaskIcon from '@/ui/assets/create-mnemonics/mask-lock.svg';
import { ReactComponent as RcIconCopyCC } from 'ui/assets/component/icon-copy-cc.svg';
import IconSuccess from 'ui/assets/success.svg';
import { message } from 'antd';
import { copyTextToClipboard } from '@/ui/utils/clipboard';
import clsx from 'clsx';
import { cn } from '@/ui/utils/cn';
import {
  backupAlert,
  backupFooter,
  backupHeader,
  backupMask,
  backupPage,
} from './classes';
import WordsMatrix from '@/ui/component/WordsMatrix';
import { useNavigate, useLocation } from 'react-router';
import IconBack from 'ui/assets/back.svg';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import { Slip39TextareaContainer } from './Slip39TextAreaContainer';
import { Popup } from '@/ui/component';
import { QRCodeCanvas } from 'qrcode.react';
import { ReactComponent as RcIconQrCode } from 'ui/assets/qrcode-cc.svg';
import { usePopupContainer } from '@/ui/hooks/usePopupContainer';
import { useWallet } from '@/ui/utils';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { useMount } from 'ahooks';
import AuthenticationModal from '@/ui/component/AuthenticationModal';
import { KEYRING_TYPE } from '@/constant';
import { useEnterPassphraseModal } from '@/ui/hooks/useEnterPassphraseModal';
import { repeat } from 'lodash';
import { useCheckSeedPhraseBackup } from '@/ui/utils/useCheckSeedPhraseBackup';
import { useHideScreenshotContextMenu } from '@/ui/hooks/useScreenshotContextMenuVisible';

const placeholderMnemonics = repeat('****** ', 12).trim();

const AddressBackupMnemonics: React.FC<{
  isInModal?: boolean;
  onClose?(): void;
}> = ({ isInModal, onClose }) => {
  const { t } = useTranslation();

  const navigate = useNavigate();
  const state = useLocation().state as {
    address?: string;
    publicKey?: string;
    data?: string;
    goBack?: boolean;
    redirectTo?: string;
  } | null;

  const [data, setData] = useState(state?.data || placeholderMnemonics);
  const [masked, setMasked] = useState(true);
  const { getContainer } = usePopupContainer();
  const wallet = useWallet();
  const currentAccount = useCurrentAccount();
  const backupAddress = state?.address || currentAccount?.address;
  useHideScreenshotContextMenu();

  const onCopyMnemonics = React.useCallback(() => {
    copyTextToClipboard(data).then((copied) => {
      if (!copied) {
        return;
      }
      message.success({
        icon: <img src={IconSuccess} className="icon icon-success" />,
        content: t('global.copied'),
        duration: 0.5,
      });
    });
  }, [data, t]);

  const handleShowQrCode = () => {
    Popup.open({
      title: t('page.backupSeedPhrase.qrCodePopupTitle'),
      size: 476,
      closable: true,
      getContainer,
      content: (
        <div>
          <div className="flex items-start gap-8 px-[12px] py-[10px] rounded-[4px] bg-r-red-light text-r-red-default mb-[20px]">
            <InfoCircleOutlined className="rotate-180" />
            <div className="text-[14px] leading-[18px] ">
              {t('page.backupSeedPhrase.qrCodePopupTips')}
            </div>
          </div>
          <div className="flex justify-center">
            <div className="p-[12px] rounded-[16px] border-rabby-neutral-line border-[1px] bg-white">
              <QRCodeCanvas value={data} size={240} />
            </div>
          </div>
        </div>
      ),
    });
  };

  const isSlip39 = React.useMemo(() => {
    return data?.split('\n').length > 1;
  }, [data]);

  // useEffect(() => {
  //   if (!data) {
  //     if (isInModal) {
  //       onClose?.();
  //     } else {
  //       history.goBack();
  //     }
  //   }
  // }, [data, history, isInModal]);

  const invokeEnterPassphrase = useEnterPassphraseModal('address');
  const { runCheckBackup } = useCheckSeedPhraseBackup(
    {
      address: backupAddress || '',
      type: currentAccount?.type || '',
    },
    {
      manual: true,
    }
  );
  useMount(() => {
    if (!state?.data && currentAccount) {
      AuthenticationModal({
        confirmText: t('global.confirm'),
        cancelText: t('global.Cancel'),
        title: t('page.addressDetail.backup-seed-phrase'),
        validationHandler: async (password: string) => {
          if (currentAccount?.type === KEYRING_TYPE.HdKeyring) {
            await invokeEnterPassphrase(currentAccount.address);
          }

          const seed = await wallet.getMnemonics(
            password,
            currentAccount.address
          );
          setData(seed);
        },
        onFinished() {},
        onCancel() {
          if (isInModal) {
            onClose?.();
          } else {
            if (state?.goBack) {
              navigate(-1);
              return;
            }

            if (state?.redirectTo) {
              navigate(state.redirectTo, { replace: true });
              return;
            }

            navigate(-1);
          }
        },
        getContainer,
        wallet,
      });
    }
  });

  // if (!data) {
  //   return null;
  // }

  return (
    <div
      className={cn(
        'page-address-backup',
        backupPage,
        isInModal ? 'min-h-0 h-[600px]' : ''
      )}
    >
      <header className={cn(backupHeader, 'relative')}>
        {!!state?.goBack && (
          <img
            src={IconBack}
            className={clsx(
              'absolute icon icon-back filter invert cursor-pointer',
              'top-[50%] left-[16px] translate-y-[-50%]'
            )}
            onClick={() => navigate(-1)}
          />
        )}
        {t('page.backupSeedPhrase.title')}
      </header>
      <div className={cn(backupAlert, 'mb-20')}>
        <InfoCircleOutlined className="rotate-180" />
        {t('page.backupSeedPhrase.alert')}
      </div>
      <div className="mb-[94px] overflow-hidden">
        <div className="relative">
          <div
            onClick={() => setMasked(false)}
            className={cn(backupMask, !masked && 'hidden')}
          >
            <img src={IconMaskIcon} className="w-[44px] h-[44px]" />
            <p className="mt-[16px] mb-0 text-white">
              {t('page.backupSeedPhrase.clickToShow')}
            </p>
          </div>
          <div className="flex items-center gap-[24px] justify-center mb-20">
            <div
              onClick={handleShowQrCode}
              className={clsx(
                'copy flex items-center justify-center gap-[6px] cursor-pointer font-normal text-13 leading-[15px] text-r-neutral-foot',
                masked ? 'invisible' : 'visible'
              )}
            >
              <ThemeIcon
                src={RcIconQrCode}
                className="text-r-neutral-foot w-[16px] h-[16px]"
              />
              {t('page.backupSeedPhrase.showQrCode')}
            </div>
            <div
              onClick={onCopyMnemonics}
              className={clsx(
                'copy flex items-center justify-center gap-[6px] cursor-pointer font-normal text-13 leading-[15px] text-r-neutral-foot',
                masked ? 'invisible' : 'visible'
              )}
            >
              <ThemeIcon
                src={RcIconCopyCC}
                className="text-r-neutral-foot w-[16px] h-[16px]"
              />
              {t('page.backupSeedPhrase.copySeedPhrase')}
            </div>
          </div>
          <div
            className="rounded-[6px] flex items-center w-full"
            style={masked ? { filter: 'blur(3px)' } : {}}
          >
            {isSlip39 ? (
              <Slip39TextareaContainer data={data || ''} />
            ) : (
              <WordsMatrix
                className="w-full bg-r-neutral-card-1"
                focusable={false}
                closable={false}
                words={data?.split(' ')}
              />
            )}
          </div>
        </div>
      </div>
      <div
        className={cn(
          backupFooter,
          'py-[18px] z-20  bg-rabby-neutral-bg-2',
          'border-t-[0.5px] border-rabby-neutral-line'
        )}
      >
        <Button
          type="primary"
          className="w-full"
          size="large"
          onClick={async () => {
            if (state?.publicKey) {
              await wallet.backupSeedPhraseConfirmed(
                state.publicKey,
                'publickey'
              );
            } else if (backupAddress) {
              await wallet.backupSeedPhraseConfirmed(backupAddress);
              runCheckBackup().catch(() => undefined);
            } else {
              message.error('Address is missing');
              return;
            }

            if (state?.redirectTo) {
              navigate(state.redirectTo, { replace: true });
              return;
            }

            navigate(-1);
          }}
        >
          {t('page.backupSeedPhrase.doneButton')}
        </Button>
      </div>
    </div>
  );
};

export default AddressBackupMnemonics;
