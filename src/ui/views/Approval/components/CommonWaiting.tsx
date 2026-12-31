import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  openInternalPageInTab,
  bindApproval,
  useApproval,
  useCommonPopupView,
  useWallet,
} from 'ui/utils';
import {
  EVENTS,
  HARDWARE_KEYRING_TYPES,
  WALLETCONNECT_STATUS_MAP,
  WALLET_BRAND_CONTENT,
  WALLET_BRAND_TYPES,
} from 'consts';
import {
  ApprovalPopupContainer,
  Props as ApprovalPopupContainerProps,
} from './Popup/ApprovalPopupContainer';
import { Account } from 'background/service/preference';
import { useScopedEventBusListener } from '@/ui/hooks/useEventBusListener';
import { adjustV } from '@/ui/utils/gnosis';
import { message } from 'antd';
import { findChain } from '@/utils/chain';
import {
  emitSignComponentAmounted,
  isSignFinishedFor,
} from '@/utils/signEvent';
import type { SigningOperation } from '@/utils/signEvent';
import { useScrollBehindMask } from './Popup/useScrollBehindMask';
import { useGetTxFailedResultInWaiting } from '@/ui/hooks/useMiniApprovalDirectSign';

interface ApprovalParams {
  from?: string;
  nonce?: string;
  address: string;
  chainId?: number;
  isGnosis?: boolean;
  data?: string[];
  account?: Account;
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

export const CommonWaiting = ({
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
    setHeight,
    setTitle,
    setVisible,
    closePopup,
    setPopupProps,
  } = useCommonPopupView();
  // Removed on unmount; see useScopedEventBusListener.
  const addScopedListener = useScopedEventBusListener();
  const [getApproval, resolveApproval, rejectApproval] = useApproval(
    bindApproval(approvalId, 'CommonWaiting')
  );
  const { t } = useTranslation();
  const { type } = params;
  const { brandName } = Object.keys(HARDWARE_KEYRING_TYPES)
    .map((key) => HARDWARE_KEYRING_TYPES[key])
    .find((item) => item.type === type);
  const [errorMessage, setErrorMessage] = React.useState('');
  const chain = findChain({
    id: params.chainId || 1,
  });
  const [connectStatus, setConnectStatus] = React.useState(
    WALLETCONNECT_STATUS_MAP.WAITING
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
    setConnectStatus(WALLETCONNECT_STATUS_MAP.WAITING);

    const autoRetryUpdate =
      !!txFailedResult?.[1] && txFailedResult?.[1] !== 'origin';
    await wallet.setRetryTxType(txFailedResult?.[1] || false);
    await wallet.resendSign(autoRetryUpdate);

    message.success(t('page.signFooterBar.ledger.resent'));
    emitSignComponentAmounted(approvalId);
  };

  const handleCancel = () => {
    rejectApproval('user cancel', { userCancelled: true });
  };

  const brandContent = React.useMemo(() => {
    switch (brandName) {
      case HARDWARE_KEYRING_TYPES.BitBox02.brandName:
        return WALLET_BRAND_CONTENT.BITBOX02;
      case HARDWARE_KEYRING_TYPES.GridPlus.brandName:
        return WALLET_BRAND_CONTENT.GRIDPLUS;
      case HARDWARE_KEYRING_TYPES.Onekey.brandName:
        return WALLET_BRAND_CONTENT.ONEKEY;
      case HARDWARE_KEYRING_TYPES.Trezor.brandName:
        return WALLET_BRAND_CONTENT.TREZOR;
      default:
        break;
    }
  }, [brandName]);

  const init = async (signal: AbortSignal) => {
    const account = params.isGnosis ? params.account! : $account;
    const approval = await getApproval();
    if (!approval || signal.aborted) return;

    const isSignText = params.isGnosis
      ? true
      : approval?.data.approvalType !== 'SignTx';
    if (!isSignText) {
      const signingTxId = approval.data.params.signingTxId;
      if (signingTxId) {
        const signingTx = await wallet.getSigningTx(signingTxId);
        if (signal.aborted) return;

        if (!signingTx?.explain && chain && !chain?.isTestnet) {
          setErrorMessage(t('page.signFooterBar.qrcode.failedToGetExplain'));
          return;
        }
      }
    }

    addScopedListener(EVENTS.COMMON_HARDWARE.REJECTED, async (data) => {
      if (type === HARDWARE_KEYRING_TYPES.Onekey.type) return;
      setErrorMessage(data);
      setConnectStatus(WALLETCONNECT_STATUS_MAP.FAILED);
    });

    addScopedListener(EVENTS.ONEKEY.REQUEST_PERMISSION_WEBUSB, async () => {
      openInternalPageInTab('request-permission?type=onekey&from=approval');
    });

    addScopedListener(EVENTS.TX_SUBMITTING, async () => {
      setConnectStatus(WALLETCONNECT_STATUS_MAP.SUBMITTING);
    });
    addScopedListener(EVENTS.SIGN_FINISHED, async (data) => {
      if (!isSignFinishedFor(data, params.signingOperation)) return;
      if (
        (type === HARDWARE_KEYRING_TYPES.Onekey.type || data.approvalId) &&
        data.approvalId !== approval.id
      )
        return;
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

    emitSignComponentAmounted(approval.id);
  };

  React.useEffect(() => {
    const lifetime = new AbortController();
    const account = params.isGnosis ? params.account! : $account;
    setTitle(
      <div className="flex justify-center items-center">
        <img src={brandContent?.icon} className="w-20 mr-8" />
        <span>
          {t('page.signFooterBar.qrcode.signWith', {
            brand: account.brandName,
          })}
        </span>
      </div>
    );
    setHeight('fit-content');
    void init(lifetime.signal).catch(console.error);
    return () => lifetime.abort();
  }, [approvalId]);

  React.useEffect(() => {
    // No dimming: the details behind are compared with the device screen.
    setPopupProps({
      styles: { mask: { backgroundColor: 'transparent' } },
      ...params?.extra?.popupProps,
    });
    return () => setPopupProps(undefined);
  }, [params?.extra?.popupProps]);

  useScrollBehindMask();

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
        setStatusProp('SENDING');
        setContent(t('page.signFooterBar.ledger.siging'));
        setDescription('');
        break;
      case WALLETCONNECT_STATUS_MAP.SUBMITTING:
        setStatusProp('SENDING');
        setContent(t('page.signFooterBar.ledger.submitting'));
        setDescription('');
        break;
      case WALLETCONNECT_STATUS_MAP.FAILED:
        setStatusProp('REJECTED');
        setContent(t('page.signFooterBar.qrcode.txFailed'));
        setDescription(errorMessage);
        break;
      case WALLETCONNECT_STATUS_MAP.SUBMITTED:
        setStatusProp('RESOLVED');
        setContent(t('page.signFooterBar.qrcode.sigCompleted'));
        setDescription('');
        break;
      default:
        break;
    }
  }, [connectStatus, errorMessage]);

  const hdType = React.useMemo(() => {
    switch (brandContent?.brand) {
      case WALLET_BRAND_TYPES.GRIDPLUS:
        return 'wireless';

      default:
        return 'wired';
    }
  }, [brandContent?.brand]);

  const { value: txFailedResult } = useGetTxFailedResultInWaiting({
    nonce: params?.nonce,
    chainId: params?.chainId,
    from: params?.from,
    status: connectStatus,
    description: description,
  });

  const failedRetryType = txFailedResult?.[1];
  React.useEffect(() => {
    if (
      [
        WALLETCONNECT_STATUS_MAP.FAILED,
        WALLETCONNECT_STATUS_MAP.REJECTED,
      ].includes(connectStatus)
    ) {
      setContent(
        failedRetryType
          ? t('page.signFooterBar.qrcode.txFailedRetry')
          : t('page.signFooterBar.qrcode.txFailed')
      );
    }
  }, [failedRetryType, connectStatus]);

  if (!brandContent) {
    throw new Error(t('page.signFooterBar.common.notSupport', [brandName]));
  }

  return (
    <ApprovalPopupContainer
      showAnimation
      compact
      hdType={hdType}
      status={statusProp}
      onRetry={handleRetry}
      content={content}
      onDone={() => setIsClickDone(true)}
      onCancel={handleCancel}
      hasMoreDescription={!!errorMessage}
      description={txFailedResult?.[0] || description}
      retryUpdateType={txFailedResult?.[1] ?? 'origin'}
    />
  );
};
