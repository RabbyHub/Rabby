import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  isSameAddress,
  bindApproval,
  useApproval,
  useCommonPopupView,
  useWallet,
} from 'ui/utils';
import {
  EVENTS,
  KEYRING_CLASS,
  KEYRING_ICONS,
  WALLETCONNECT_STATUS_MAP,
} from 'consts';
import {
  ApprovalPopupContainer,
  Props as ApprovalPopupContainerProps,
} from './Popup/ApprovalPopupContainer';
import { Account } from 'background/service/preference';
import { useScopedEventBusListener } from '@/ui/hooks/useEventBusListener';
import { adjustV } from '@/ui/utils/gnosis';
import { message } from 'antd';
import { useThemeMode } from '@/ui/hooks/usePreference';
import { pickKeyringThemeIcon } from '@/utils/account';
import { id } from 'ethers/lib/utils';
import { findChain } from '@/utils/chain';
import {
  emitSignComponentAmounted,
  isSignFinishedFor,
} from '@/utils/signEvent';
import type { SigningOperation } from '@/utils/signEvent';
import { useAsync } from 'react-use';
import type { RetryUpdateType } from '@/background/utils/errorTxRetry';
import { useGetTxFailedResultInWaiting } from '@/ui/hooks/useMiniApprovalDirectSign';
import { useIsBunkerRefusal } from '@/ui/hooks/useBunkerSealed';

interface ApprovalParams {
  address: string;
  chainId?: number;
  from?: string;
  nonce?: string;
  isGnosis?: boolean;
  data?: string[];
  account?: Account;
  $account: Account;
  $ctx?: any;
  extra?: Record<string, any>;
  type: string;
  safeMessage?: {
    safeMessageHash: string;
    safeAddress: string;
    message: string;
    chainId: number;
  };
  stay?: boolean;
  safeTxHash?: string;
  signingOperation?: SigningOperation;
}

export const PrivatekeyWaiting = ({
  params,
  account: $account,
  approvalId,
}: {
  params: ApprovalParams;
  account: Account;
  approvalId?: string;
}) => {
  const wallet = useWallet();
  const {
    setTitle,
    setVisible,
    closePopup,
    setHeight,
    setPopupProps,
  } = useCommonPopupView();
  // Removed on unmount; see useScopedEventBusListener.
  const addScopedListener = useScopedEventBusListener();
  const [getApproval, resolveApproval, rejectApproval] = useApproval(
    bindApproval(approvalId, 'PrivatekeyWaiting')
  );
  const { t } = useTranslation();
  const { type } = params;
  const [errorMessage, setErrorMessage] = React.useState('');
  const chain = findChain({
    id: params.chainId || 1,
  });
  const [connectStatus, setConnectStatus] = React.useState(
    WALLETCONNECT_STATUS_MAP.SUBMITTING
  );
  const [result, setResult] = React.useState('');
  const [isClickDone, setIsClickDone] = React.useState(false);
  const [signFinishedData, setSignFinishedData] = React.useState<{
    data: any;
    approvalId: string;
  }>();
  const [statusProp, setStatusProp] = React.useState<
    ApprovalPopupContainerProps['status']
  >('SENDING');
  const [content, setContent] = React.useState('');
  const [description, setDescription] = React.useState('');

  const handleRetry = async () => {
    if (connectStatus === WALLETCONNECT_STATUS_MAP.SUBMITTING) {
      message.success(t('page.signFooterBar.ledger.resubmited'));
      return;
    }
    setConnectStatus(WALLETCONNECT_STATUS_MAP.SUBMITTING);

    const autoRetryUpdate =
      !!txFailedResult?.[1] && txFailedResult?.[1] !== 'origin';
    await wallet.setRetryTxType(txFailedResult?.[1] || false);
    await wallet.resendSign(autoRetryUpdate);

    message.success(t('page.signFooterBar.ledger.resent'));
    emitSignComponentAmounted();
  };
  const isSignText = /personalSign|SignTypedData/.test(
    params?.extra?.signTextMethod
  );

  const handleCancel = () => {
    rejectApproval('user cancel', { userCancelled: true });
  };

  const { isDarkTheme } = useThemeMode();

  const brandContent = React.useMemo(() => {
    switch (type) {
      case KEYRING_CLASS.PRIVATE_KEY:
        return {
          name: 'Private Key',
          icon:
            pickKeyringThemeIcon(KEYRING_CLASS.PRIVATE_KEY, isDarkTheme) ||
            KEYRING_ICONS[KEYRING_CLASS.PRIVATE_KEY],
        };
      case KEYRING_CLASS.MNEMONIC:
        return {
          name: 'Seed Phrase',
          icon:
            pickKeyringThemeIcon(KEYRING_CLASS.MNEMONIC, isDarkTheme) ||
            KEYRING_ICONS[KEYRING_CLASS.MNEMONIC],
        };
      default:
        break;
    }
  }, [type, isDarkTheme]);

  const account = params.isGnosis ? params.account! : $account;

  const init = async () => {
    const account = params.isGnosis ? params.account! : $account;

    const approval = await getApproval();

    const isSignText = params.isGnosis
      ? true
      : approval?.data.approvalType !== 'SignTx';

    if (!isSignText) {
      const signingTxId = approval.data.params.signingTxId;
      if (signingTxId) {
        const signingTx = await wallet.getSigningTx(signingTxId);

        if (!signingTx?.explain && chain && !chain.isTestnet) {
          setErrorMessage(t('page.signFooterBar.qrcode.failedToGetExplain'));
          return;
        }
      }
    }

    addScopedListener(EVENTS.TX_SUBMITTING, async () => {
      setConnectStatus(WALLETCONNECT_STATUS_MAP.SUBMITTING);
    });
    addScopedListener(EVENTS.SIGN_FINISHED, async (data) => {
      if (!isSignFinishedFor(data, params.signingOperation)) return;
      if (data.success) {
        let sig = data.data;
        setResult(sig);
        setConnectStatus(WALLETCONNECT_STATUS_MAP.SUBMITTED);
        try {
          if (params.isGnosis) {
            sig = adjustV('eth_signTypedData', sig);
            const safeMessage = params.safeMessage;
            if (safeMessage) {
              await wallet.handleGnosisMessage({
                signature: data.data,
                signerAddress: params.account!.address!,
              });
            } else {
              const sigs = await wallet.getGnosisTransactionSignatures(
                params.safeTxHash
              );
              if (sigs.length > 0) {
                await wallet.gnosisAddConfirmation(
                  account.address,
                  data.data,
                  params.safeTxHash
                );
              } else {
                await wallet.gnosisAddSignature(
                  account.address,
                  data.data,
                  params.safeTxHash
                );
                await wallet.postGnosisTransaction(params.safeTxHash);
              }
            }
          }
        } catch (e) {
          setConnectStatus(WALLETCONNECT_STATUS_MAP.FAILED);
          setErrorMessage(e.message);
          console.error(e);
          return;
        }

        setSignFinishedData({
          data: sig,
          approvalId: approval.id,
        });
      } else {
        setConnectStatus(WALLETCONNECT_STATUS_MAP.FAILED);
        setErrorMessage(data.errorMsg);
      }
    });

    emitSignComponentAmounted();
  };

  React.useEffect(() => {
    (async () => {
      setTitle(
        <div className="flex justify-center items-center">
          <img src={brandContent?.icon} className="w-20 mr-8" />
          <span>
            {t('page.signFooterBar.qrcode.signWith', {
              brand: brandContent?.name,
            })}
          </span>
        </div>
      );
      // don't show popup when sign text
      if (isSignText) {
        setHeight(0);
      } else {
        setHeight('fit-content');
      }
      init();
    })();
  }, []);

  React.useEffect(() => {
    setPopupProps(params?.extra?.popupProps);
  }, [params?.extra?.popupProps]);

  const { stay = false } = params || {};
  React.useEffect(() => {
    if (signFinishedData && isClickDone) {
      // Settle before closing: closePopup() unmounts this component, which
      // would flip resolveApproval's mounted-check and reject a settlement still in progress.
      resolveApproval(signFinishedData.data, stay, false).then(() => {
        closePopup();
      });
    }
  }, [signFinishedData, isClickDone]);

  React.useEffect(() => {
    setVisible(true);
    switch (connectStatus) {
      case WALLETCONNECT_STATUS_MAP.WAITING:
      case WALLETCONNECT_STATUS_MAP.SUBMITTING:
        setStatusProp('SENDING');
        setContent(t('page.signFooterBar.ledger.submitting'));
        setDescription('');
        break;
      case WALLETCONNECT_STATUS_MAP.FAILED:
        setStatusProp('FAILED');
        setContent(t('page.signFooterBar.qrcode.txFailed'));
        setDescription(errorMessage);
        break;
      case WALLETCONNECT_STATUS_MAP.SUBMITTED:
        // immediate close popup when sign text
        if (isSignText) {
          setIsClickDone(true);
        }
        setStatusProp('RESOLVED');
        setContent(t('page.signFooterBar.qrcode.sigCompleted'));
        setDescription('');
        break;
      default:
        setDescription('');
        break;
    }
  }, [connectStatus, errorMessage]);

  const { value: txFailedResult } = useGetTxFailedResultInWaiting({
    nonce: params?.nonce,
    chainId: params?.chainId,
    status: connectStatus,
    from: params.from,
    description,
  });

  const failedRetryType = txFailedResult?.[1];
  const isBunkerRefusal = useIsBunkerRefusal();
  React.useEffect(() => {
    if (
      [
        WALLETCONNECT_STATUS_MAP.FAILED,
        WALLETCONNECT_STATUS_MAP.REJECTED,
      ].includes(connectStatus)
    ) {
      setHeight('fit-content');
      setContent(
        isBunkerRefusal(description)
          ? t('page.bunker.notSigned')
          : failedRetryType
          ? t('page.signFooterBar.qrcode.txFailedRetry')
          : t('page.signFooterBar.qrcode.txFailed')
      );
    }
  }, [failedRetryType, connectStatus, description, isBunkerRefusal]);

  if (isSignText && connectStatus !== WALLETCONNECT_STATUS_MAP.FAILED) {
    return null;
  }

  return (
    <ApprovalPopupContainer
      showAnimation
      hdType={'privatekey'}
      status={statusProp}
      onRetry={handleRetry}
      content={content}
      onDone={() => setIsClickDone(true)}
      onCancel={handleCancel}
      hasMoreDescription={!!description}
      description={txFailedResult?.[0] || description}
      retryUpdateType={txFailedResult?.[1] ?? 'origin'}
    />
  );
};
