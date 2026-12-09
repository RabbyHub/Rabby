import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, message } from 'antd';
import * as Sentry from '@sentry/browser';
import {
  bindApproval,
  isSameAddress,
  useApproval,
  useCommonPopupView,
  useWallet,
} from 'ui/utils';
import { adjustV } from 'ui/utils/gnosis';
import {
  EVENTS,
  WALLETCONNECT_STATUS_MAP,
  WALLET_BRAND_CONTENT,
  WALLET_BRAND_TYPES,
} from 'consts';
import { Account } from 'background/service/preference';
import type { BurnerSignRequest } from '@/background/service/keyring/eth-burner-keyring/eth-burner-keyring';
import {
  BurnerCardError,
  BurnerCardInfo,
  readCard,
  signWithPin,
} from '@/utils/burner/burnerCard';
import {
  burnerCardCheck,
  burnerPinGuard,
  useBurnerGateway,
} from '@/ui/utils/burner/gatewaySession';
import { getBurnerErrorMessage } from '@/ui/utils/burner/getBurnerErrorMessage';
import {
  BurnerCardSummary,
  BurnerPairing,
  BurnerPinForm,
} from '@/ui/component/BurnerCard';
import { useScopedEventBusListener } from '@/ui/hooks/useEventBusListener';
import { useGetTxFailedResultInWaiting } from '@/ui/hooks/useMiniApprovalDirectSign';
import {
  emitSignComponentAmounted,
  isSignFinishedFor,
} from '@/utils/signEvent';
import type { SigningOperation } from '@/utils/signEvent';
import {
  ApprovalPopupContainer,
  Props as ApprovalPopupContainerProps,
} from './Popup/ApprovalPopupContainer';

interface ApprovalParams {
  chainId?: number;
  from?: string;
  nonce?: string;
  isGnosis?: boolean;
  account?: Account;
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

/**
 * Waiting page for Burner accounts: answers the keyring's sign request with
 * the card through the HaLo Gateway. The PIN is typed here and goes only into
 * the end-to-end encrypted command to the phone.
 *
 * Signing takes one tap: the signature is checked against the account, so the
 * card is read first only after an attempt that did not succeed.
 */
export const BurnerWaiting = ({
  params,
  account: $account,
  approvalId,
}: {
  params: ApprovalParams;
  account: Account;
  approvalId?: string;
}) => {
  const wallet = useWallet();
  const { t } = useTranslation();
  const {
    setHeight,
    setTitle,
    setVisible,
    closePopup,
    setPopupProps,
  } = useCommonPopupView();
  const addScopedListener = useScopedEventBusListener();
  const [getApproval, resolveApproval, rejectApproval] = useApproval(
    bindApproval(approvalId, 'BurnerWaiting')
  );
  const account = params.isGnosis ? params.account! : $account;
  const brand = WALLET_BRAND_CONTENT[WALLET_BRAND_TYPES.BURNER];
  const { session, status, restart } = useBurnerGateway();

  const [request, setRequest] = React.useState<BurnerSignRequest>();
  const [card, setCard] = React.useState<BurnerCardInfo>();
  const [busy, setBusy] = React.useState(false);
  const [panelError, setPanelError] = React.useState('');
  const [connectStatus, setConnectStatus] = React.useState(
    WALLETCONNECT_STATUS_MAP.WAITING
  );
  const [errorMessage, setErrorMessage] = React.useState('');
  const [signFinishedData, setSignFinishedData] = React.useState<any>();
  const [isClickDone, setIsClickDone] = React.useState(false);
  const [checkFirst, setCheckFirst] = React.useState(() =>
    burnerCardCheck.isNeeded(account.address)
  );
  const requestRef = React.useRef<BurnerSignRequest>();
  const readingFor = React.useRef<object>();
  const signatureSent = React.useRef(false);
  // the event listeners are bound once; a new QR code replaces the session
  const sessionRef = React.useRef(session);
  sessionRef.current = session;

  const holdRequest = (req?: BurnerSignRequest) => {
    requestRef.current = req;
    setRequest(req);
  };

  // The first request for this account stays on screen: another one never
  // takes its place under the user's PIN.
  const acceptRequest = (req?: BurnerSignRequest) => {
    if (
      !req ||
      requestRef.current ||
      !isSameAddress(req.address, account.address)
    ) {
      return;
    }
    signatureSent.current = false;
    holdRequest(req);
    setConnectStatus(WALLETCONNECT_STATUS_MAP.WAITING);
    setErrorMessage('');
    setPanelError('');
  };

  const showFailure = (failure: number, description: string) => {
    sessionRef.current.abort();
    signatureSent.current = false;
    holdRequest(undefined);
    setErrorMessage(description);
    setConnectStatus(failure);
  };

  const submitToSafe = async (signature: string) => {
    const sig = adjustV('eth_signTypedData', signature);
    if (params.safeMessage) {
      await wallet.handleGnosisMessage({
        signature,
        signerAddress: account.address,
      });
      return sig;
    }
    const sigs = await wallet.getGnosisTransactionSignatures(params.safeTxHash);
    if (sigs.length > 0) {
      await wallet.gnosisAddConfirmation(
        account.address,
        sig,
        params.safeTxHash
      );
    } else {
      await wallet.gnosisAddSignature(account.address, sig, params.safeTxHash);
      await wallet.postGnosisTransaction(params.safeTxHash);
    }
    return sig;
  };

  const init = async (isActive: () => boolean) => {
    const approval = await getApproval();
    if (!approval || !isActive()) return;

    addScopedListener(EVENTS.BURNER.SIGN_REQUEST, acceptRequest);
    addScopedListener(EVENTS.COMMON_HARDWARE.REJECTED, async (data) => {
      const live = await wallet.getBurnerSignRequest(account.address);
      // a request is still waiting for this page: the rejection is not its own
      if (live && (!requestRef.current || live.id === requestRef.current.id)) {
        return;
      }
      showFailure(
        WALLETCONNECT_STATUS_MAP.REJECTED,
        typeof data === 'string' ? data : data?.message
      );
    });
    addScopedListener(EVENTS.TX_SUBMITTING, () => {
      setConnectStatus(WALLETCONNECT_STATUS_MAP.SUBMITTING);
    });
    addScopedListener(EVENTS.SIGN_FINISHED, async (data) => {
      if (!isSignFinishedFor(data, params.signingOperation)) return;
      if (data.approvalId && data.approvalId !== approval.id) return;
      if (!data.success) {
        showFailure(WALLETCONNECT_STATUS_MAP.FAILED, data.errorMsg);
        return;
      }
      holdRequest(undefined);
      setConnectStatus(WALLETCONNECT_STATUS_MAP.SUBMITTED);
      let sig = data.data;
      try {
        if (params.isGnosis) sig = await submitToSafe(sig);
      } catch (e) {
        Sentry.captureException(e);
        showFailure(WALLETCONNECT_STATUS_MAP.FAILED, e?.message);
        return;
      }
      setSignFinishedData({ data: sig });
    });
    emitSignComponentAmounted(approval.id);
    acceptRequest(await wallet.getBurnerSignRequest(account.address));
  };

  React.useEffect(() => {
    const lifetime = new AbortController();
    setTitle(
      <div className="flex justify-center items-center">
        <img src={brand.icon} className="w-20 mr-8" />
        <span>
          {t('page.signFooterBar.qrcode.signWith', { brand: 'Burner' })}
        </span>
      </div>
    );
    setHeight('fit-content');
    setVisible(true);
    init(() => !lifetime.signal.aborted).catch(console.error);

    return () => lifetime.abort();
  }, [approvalId]);

  // leaving the page abandons whatever is still on the phone
  React.useEffect(() => () => session.abort(), [session]);

  React.useEffect(() => {
    setPopupProps(params?.extra?.popupProps);
  }, [params?.extra?.popupProps]);

  const { stay = false } = params || {};
  React.useEffect(() => {
    if (signFinishedData && isClickDone) {
      // Settle before closing: closePopup() unmounts this component, which
      // would reject a settlement still in progress.
      resolveApproval(signFinishedData.data, stay, false).then(() => {
        closePopup();
      });
    }
  }, [signFinishedData, isClickDone]);

  // a phone that dropped off may come back with another card
  React.useEffect(() => {
    setCard(undefined);
    readingFor.current = undefined;
  }, [session, session.phoneEpoch]);

  const readCardBeforePin = async () => {
    setBusy(true);
    setPanelError('');
    try {
      const info = await readCard(session);
      if (!isSameAddress(info.address, account.address)) {
        throw new Error(
          t('page.signFooterBar.burner.wrongCard', { address: info.address })
        );
      }
      setCard(info);
    } catch (e) {
      setPanelError(getBurnerErrorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  // After a failed attempt, read the card (no PIN) so a wrong card is caught
  // before the next PIN and the failed-attempt counter is visible.
  React.useEffect(() => {
    if (!checkFirst || !request || status !== 'connected' || card || busy) {
      return;
    }
    if (readingFor.current === session) return;
    readingFor.current = session;
    readCardBeforePin();
  }, [checkFirst, request, status, session, card, busy]);

  const handleSign = async (pin: string) => {
    if (!request || (checkFirst && !card)) return;
    const req = request;
    setBusy(true);
    setPanelError('');
    try {
      // the background may have restarted or replaced the request
      const live = await wallet.getBurnerSignRequest(account.address);
      if (live?.id !== req.id) {
        throw new Error(t('page.signFooterBar.burner.requestGone'));
      }
      burnerCardCheck.require(account.address);
      const signature = await signWithPin({
        guard: burnerPinGuard,
        transport: session,
        requestId: req.id,
        keyNo: req.keyNo,
        digest: req.digest,
        pin,
        expectedAddress: account.address,
      });
      burnerCardCheck.clear(account.address);
      setCheckFirst(false);
      signatureSent.current = true;
      holdRequest(undefined);
      await wallet.submitBurnerSignature(req.id, signature);
    } catch (e) {
      // read the card (and its counter) again before any further PIN
      setCheckFirst(burnerCardCheck.isNeeded(account.address));
      setCard(undefined);
      readingFor.current = undefined;
      if ((e as BurnerCardError)?.kind === 'unknown-outcome') session.close();
      const description = getBurnerErrorMessage(e, t);
      // a request that was cancelled or replaced already reported why
      if (requestRef.current?.id === req.id || signatureSent.current) {
        showFailure(WALLETCONNECT_STATUS_MAP.REJECTED, description);
        wallet.rejectBurnerSignRequest(req.id, description);
      }
    } finally {
      setBusy(false);
    }
  };

  const { value: txFailedResult } = useGetTxFailedResultInWaiting({
    nonce: params?.nonce,
    chainId: params?.chainId,
    status: connectStatus,
    from: params.from,
    description: errorMessage,
  });

  const handleRetry = async () => {
    if (
      connectStatus === WALLETCONNECT_STATUS_MAP.SUBMITTING ||
      (connectStatus === WALLETCONNECT_STATUS_MAP.WAITING &&
        signatureSent.current)
    ) {
      message.success(t('page.signFooterBar.ledger.resubmited'));
      return;
    }
    signatureSent.current = false;
    setConnectStatus(WALLETCONNECT_STATUS_MAP.WAITING);
    setErrorMessage('');
    const retryType = txFailedResult?.[1];
    await wallet.setRetryTxType(retryType || false);
    await wallet.resendSign(!!retryType && retryType !== 'origin');
    message.success(t('page.signFooterBar.ledger.resent'));
    emitSignComponentAmounted(approvalId);
  };

  const handleCancel = () => {
    session.abort();
    if (request) wallet.rejectBurnerSignRequest(request.id, 'User cancelled');
    rejectApproval('user cancel', { userCancelled: true });
  };

  if (request && connectStatus === WALLETCONNECT_STATUS_MAP.WAITING) {
    return (
      <div className="flex flex-col items-center gap-16 px-20 pb-20">
        <BurnerPairing session={session} onRestart={restart} />
        {status === 'connected' && checkFirst && !card && (
          <>
            <div className="text-r-neutral-body text-13 text-center">
              {busy
                ? t('page.signFooterBar.burner.reading')
                : t('page.signFooterBar.burner.readFailed')}
            </div>
            {!busy && (
              <Button block onClick={readCardBeforePin}>
                {t('page.signFooterBar.burner.readAgain')}
              </Button>
            )}
          </>
        )}
        {status === 'connected' && (!checkFirst || card) && (
          <>
            {card && <BurnerCardSummary card={card} />}
            <BurnerPinForm
              busy={busy}
              submitText={t('page.signFooterBar.burner.sign')}
              onSubmit={handleSign}
            />
            {busy && (
              <div className="text-r-neutral-body text-13 text-center">
                {t('page.signFooterBar.burner.tapToSign')}
              </div>
            )}
          </>
        )}
        {panelError && (
          <div className="w-full text-r-red-default text-13 leading-[18px] break-words">
            {panelError}
          </div>
        )}
        <Button type="link" onClick={handleCancel}>
          {t('global.Cancel')}
        </Button>
      </div>
    );
  }

  const isFailed =
    connectStatus === WALLETCONNECT_STATUS_MAP.FAILED ||
    connectStatus === WALLETCONNECT_STATUS_MAP.REJECTED;
  const popup: Pick<
    ApprovalPopupContainerProps,
    'status' | 'content' | 'description'
  > = isFailed
    ? {
        status:
          connectStatus === WALLETCONNECT_STATUS_MAP.FAILED
            ? 'FAILED'
            : 'REJECTED',
        content: txFailedResult?.[1]
          ? t('page.signFooterBar.qrcode.txFailedRetry')
          : t('page.signFooterBar.qrcode.txFailed'),
        description: txFailedResult?.[0] || errorMessage,
      }
    : connectStatus === WALLETCONNECT_STATUS_MAP.SUBMITTED
    ? {
        status: 'RESOLVED',
        content: t('page.signFooterBar.qrcode.sigCompleted'),
      }
    : {
        status: 'SENDING',
        content:
          connectStatus === WALLETCONNECT_STATUS_MAP.SUBMITTING
            ? t('page.signFooterBar.ledger.submitting')
            : t('page.signFooterBar.ledger.siging'),
      };

  return (
    <ApprovalPopupContainer
      showAnimation
      hdType="qrcode"
      {...popup}
      onRetry={handleRetry}
      onDone={() => setIsClickDone(true)}
      onCancel={handleCancel}
      retryUpdateType={txFailedResult?.[1] ?? 'origin'}
      hasMoreDescription={isFailed}
    />
  );
};
