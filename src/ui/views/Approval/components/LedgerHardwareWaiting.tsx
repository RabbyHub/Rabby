import { useScopedEventBusListener } from '@/ui/hooks/useEventBusListener';
import { useLedgerStatus } from '@/ui/component/ConnectStatus/useLedgerStatus';
import { findChain } from '@/utils/chain';
import {
  emitSignComponentAmounted,
  isSignFinishedFor,
} from '@/utils/signEvent';
import type { SigningOperation } from '@/utils/signEvent';
import * as Sentry from '@sentry/browser';
import { message } from 'antd';
import { Account } from 'background/service/preference';
import { EVENTS, WALLETCONNECT_STATUS_MAP } from 'consts';
import React from 'react';
import { useTranslation } from 'react-i18next';
import LedgerSVG from 'ui/assets/walletlogo/ledger.svg';
import {
  openInternalPageInTab,
  bindApproval,
  useApproval,
  useCommonPopupView,
  useWallet,
} from 'ui/utils';
import { adjustV } from 'ui/utils/gnosis';
import {
  ApprovalPopupContainer,
  Props as ApprovalPopupContainerProps,
} from './Popup/ApprovalPopupContainer';
import {
  getLedgerBlindSigningDisabledText,
  isLedgerBlindSigningDisabledError,
  isLedgerLockError,
} from '@/ui/utils/ledger';
import { useGetTxFailedResultInWaiting } from '@/ui/hooks/useMiniApprovalDirectSign';

interface ApprovalParams {
  address: string;
  chainId?: number;
  isGnosis?: boolean;
  data?: string[];
  account?: Account;
  from?: string;
  nonce?: string;
  gasPrice?: string;
  maxFeePerGas?: string;
  $ctx?: any;
  extra?: Record<string, any>;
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

const LedgerHardwareWaiting = ({
  params,
  account: $account,
  approvalId,
}: {
  params: ApprovalParams;
  account: Account;
  approvalId?: string;
}) => {
  const {
    height,
    setTitle,
    setVisible,
    setHeight,
    closePopup,
    setPopupProps,
  } = useCommonPopupView();
  const [statusProp, setStatusProp] = React.useState<
    ApprovalPopupContainerProps['status']
  >('SENDING');
  const [content, setContent] = React.useState('');
  const [description, setDescription] = React.useState('');
  const wallet = useWallet();

  const [connectStatus, setConnectStatus] = React.useState(
    WALLETCONNECT_STATUS_MAP.WAITING
  );
  // Removed on unmount; see useScopedEventBusListener.
  const addScopedListener = useScopedEventBusListener();
  const [getApproval, resolveApproval, rejectApproval] = useApproval(
    bindApproval(approvalId, 'LedgerHardwareWaiting')
  );
  const chain = findChain({
    id: params.chainId || 1,
  });
  const { t } = useTranslation();
  const [isSignText, setIsSignText] = React.useState(false);
  const [result, setResult] = React.useState('');
  const [errorMessage, setErrorMessage] = React.useState('');
  const [isClickDone, setIsClickDone] = React.useState(false);
  const [signFinishedData, setSignFinishedData] = React.useState<{
    data: any;
    approvalId: string;
  }>();
  const { status: sessionStatus } = useLedgerStatus();
  const firstConnectRef = React.useRef<boolean>(false);
  const mountedRef = React.useRef(false);
  const showDueToStatusChangeRef = React.useRef(false);

  const handleCancel = () => {
    rejectApproval('user cancel', { userCancelled: true });
  };

  const handleRetry = async (showToast = true) => {
    if (connectStatus === WALLETCONNECT_STATUS_MAP.SUBMITTING) {
      message.success(t('page.signFooterBar.ledger.resubmited'));
      return;
    }
    if (sessionStatus === 'DISCONNECTED') return;
    setConnectStatus(WALLETCONNECT_STATUS_MAP.WAITING);

    const autoRetryUpdate =
      !!txFailedResult?.[1] && txFailedResult?.[1] !== 'origin';
    await wallet.setRetryTxType(txFailedResult?.[1] || false);
    await wallet.resendSign(autoRetryUpdate);
    if (showToast) {
      message.success(t('page.signFooterBar.ledger.resent'));
    }
    emitSignComponentAmounted();
  };

  // const handleClickResult = () => {
  //   const url = chain.scanLink.replace(/_s_/, result);
  //   openInTab(url);
  // };

  const init = async () => {
    const account = params.isGnosis ? params.account! : $account;
    const approval = await getApproval();

    const isSignText = params.isGnosis
      ? true
      : approval?.data.approvalType !== 'SignTx';
    setIsSignText(isSignText);
    if (!isSignText) {
      const signingTxId = approval.data.params.signingTxId;
      // const tx = approval.data?.params;
      if (signingTxId) {
        // const { nonce, from, chainId } = tx;
        // const explain = await wallet.getExplainCache({
        //   nonce: Number(nonce),
        //   address: from,
        //   chainId: Number(chainId),
        // });

        const signingTx = await wallet.getSigningTx(signingTxId);

        if (!signingTx?.explain && chain && !chain.isTestnet) {
          setErrorMessage(t('page.signFooterBar.qrcode.failedToGetExplain'));
          return;
        }
      }
    }
    addScopedListener(EVENTS.COMMON_HARDWARE.REJECTED, async (data) => {
      setErrorMessage(data);
      if (/DisconnectedDeviceDuringOperation/i.test(data)) {
        await rejectApproval('User rejected the request.');
        openInternalPageInTab('request-permission?type=ledger&from=approval');
      }
      setConnectStatus(WALLETCONNECT_STATUS_MAP.REJECTED);
    });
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
            const sigs = await wallet.getGnosisTransactionSignatures(
              params.safeTxHash
            );
            const safeMessage = params.safeMessage;
            if (safeMessage) {
              await wallet.handleGnosisMessage({
                signature: data.data,
                signerAddress: params.account!.address!,
              });
            } else {
              if (sigs.length > 0) {
                await wallet.gnosisAddConfirmation(
                  account.address,
                  sig,
                  params.safeTxHash
                );
              } else {
                await wallet.gnosisAddSignature(
                  account.address,
                  sig,
                  params.safeTxHash
                );
                await wallet.postGnosisTransaction(params.safeTxHash);
              }
            }
          }
        } catch (e) {
          Sentry.captureException(e);
          setConnectStatus(WALLETCONNECT_STATUS_MAP.FAILED);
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
    if (firstConnectRef.current) {
      // if (sessionStatus === 'DISCONNECTED') {
      //   setVisible(false);
      //   message.error(t('page.signFooterBar.ledger.notConnected'));
      // }
    }

    if (sessionStatus === 'CONNECTED') {
      firstConnectRef.current = true;
    }
  }, [sessionStatus]);

  React.useEffect(() => {
    setTitle(
      <div className="flex justify-center items-center">
        <img src={LedgerSVG} className="w-20 mr-8" />
        <span>
          {t('page.signFooterBar.qrcode.signWith', { brand: 'Ledger' })}
        </span>
      </div>
    );
    setHeight('fit-content');

    init();
    mountedRef.current = true;
  }, []);

  React.useEffect(() => {
    setPopupProps(params?.extra?.popupProps);
  }, [params?.extra?.popupProps]);

  // React.useEffect(() => {
  //   if (visible && mountedRef.current && !showDueToStatusChangeRef.current) {
  //     console.log('handle retry');
  //     handleRetry(false);
  //   }
  //   showDueToStatusChangeRef.current = false;
  // }, [visible]);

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
    showDueToStatusChangeRef.current = true;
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
      case WALLETCONNECT_STATUS_MAP.REJECTED:
        setStatusProp('REJECTED');
        setContent(t('page.signFooterBar.qrcode.txFailed'));
        setDescription(errorMessage);
        break;
      case WALLETCONNECT_STATUS_MAP.FAILED:
        setStatusProp('FAILED');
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

  const currentDescription = React.useMemo(() => {
    if (isLedgerLockError(description)) {
      return t('page.signFooterBar.ledger.unlockAlert');
    } else if (isLedgerBlindSigningDisabledError(description)) {
      return getLedgerBlindSigningDisabledText(t, description);
    } else if (
      description.includes('0x6e00') ||
      description.includes('0x6b00')
    ) {
      return t('page.signFooterBar.ledger.updateFirmwareAlert');
    } else if (description.includes('0x6985')) {
      return t('page.signFooterBar.ledger.txRejectedByLedger');
    }

    return description;
  }, [description, t]);

  const showOriginDesc = React.useCallback(() => {
    if (isLedgerLockError(description)) {
      return t('page.signFooterBar.ledger.unlockAlert');
    } else if (isLedgerBlindSigningDisabledError(description)) {
      return getLedgerBlindSigningDisabledText(t, description);
    } else if (
      description.includes('0x6e00') ||
      description.includes('0x6b00')
    ) {
      return t('page.signFooterBar.ledger.updateFirmwareAlert');
    } else if (description.includes('0x6985')) {
      return t('page.signFooterBar.ledger.txRejectedByLedger');
    }

    return undefined;
  }, [description, t]);

  const { value: txFailedResult } = useGetTxFailedResultInWaiting({
    nonce: params?.nonce,
    chainId: params?.chainId,
    status: connectStatus,
    from: params.from,
    description,
    showOriginDesc,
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

  return (
    <ApprovalPopupContainer
      showAnimation
      hdType="wired"
      status={statusProp}
      onRetry={() => handleRetry()}
      onDone={() => setIsClickDone(true)}
      onCancel={handleCancel}
      description={
        <>
          {txFailedResult?.[0] || currentDescription}
          {(isLedgerBlindSigningDisabledError(description) ||
            description.includes('EthAppPleaseEnableContractData')) && (
            <a
              className="underline text-r-blue-default block text-center mt-8"
              href="https://support.ledger.com/hc/en-us/articles/4405481324433-Enable-blind-signing-in-the-Ethereum-ETH-app?docs=true"
              onClick={(e) => {
                e.preventDefault();
                window.open(
                  e.currentTarget.href,
                  '_blank',
                  'noopener,noreferrer'
                );
              }}
            >
              {t('page.signFooterBar.ledger.blindSigTutorial')}
            </a>
          )}
        </>
      }
      content={content}
      hasMoreDescription={statusProp === 'REJECTED' || statusProp === 'FAILED'}
      retryUpdateType={txFailedResult?.[1] ?? 'origin'}
    />
  );
};

export default LedgerHardwareWaiting;
