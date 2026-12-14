import { Account } from '@/background/service/preference';
import { ReactComponent as RcIconCheckedCC } from '@/ui/assets/icon-checked-cc.svg';
import { useThemeMode } from '@/ui/hooks/usePreference';
import { Chain } from '@/types/chain';
import { Result } from '@rabby-wallet/rabby-security-engine';
import { Level } from '@rabby-wallet/rabby-security-engine/dist/rules';
import clsx from 'clsx';
import { EVENTS } from 'consts';
import React, { ReactNode, useRef } from 'react';
import { ReactComponent as LedgerSVG } from 'ui/assets/walletlogo/ledger.svg';
import { Props as ActionGroupProps } from '../FooterBar/ActionGroup';
import { GasLessConfig } from '../FooterBar/GasLessComponents';
import { ProcessActions } from '../FooterBar/ProcessActions';
import { Dots } from '../Popup/Dots';
import { BatchSignTxTaskType } from './useBatchSignTxTask';
import { useLedgerStatus } from '@/ui/component/ConnectStatus/useLedgerStatus';
import {
  isLedgerConnectionOpeningError,
  isLedgerConnectionRecoverableError,
  isLedgerDisconnectedError,
  isLedgerLockError,
} from '@/ui/utils/ledger';
import eventBus from '@/eventBus';
import { Popup } from '@/ui/component';
import { useTranslation } from 'react-i18next';
import { Ledger } from '../../../CommonPopup/Ledger';
import { useMemoizedFn, useDebounceEffect } from 'ahooks';
import { DrawerProps } from 'antd';
import {
  useDirectSigning,
  useSetDirectSigning,
} from '@/ui/hooks/useMiniApprovalDirectSign';

interface Props extends ActionGroupProps {
  chain?: Chain;
  gnosisAccount?: Account;
  securityLevel?: Level;
  origin?: string;
  originLogo?: string;
  hasUnProcessSecurityResult?: boolean;
  hasShadow?: boolean;
  isTestnet?: boolean;
  engineResults?: Result[];
  useGasLess?: boolean;
  showGasLess?: boolean;
  enableGasLess?: () => void;
  canUseGasLess?: boolean;
  Header?: React.ReactNode;
  Main?: React.ReactNode;
  gasLessFailedReason?: string;
  isWatchAddr?: boolean;
  gasLessConfig?: GasLessConfig;
  isGasNotEnough?: boolean;
  task: BatchSignTxTaskType;
  footer?: ReactNode;
  getContainer?: DrawerProps['getContainer'];
}

export const MiniLedgerAction: React.FC<Props> = ({
  origin,
  originLogo,
  gnosisAccount,
  securityLevel,
  engineResults = [],
  hasUnProcessSecurityResult,
  hasShadow = false,
  showGasLess = false,
  useGasLess = false,
  canUseGasLess = false,
  enableGasLess,
  Header,
  Main,
  gasLessFailedReason,
  isWatchAddr,
  gasLessConfig,
  task,
  account,
  footer,
  onSubmit,
  getContainer,
  isMiniSignTx,
  disabledProcess,
  directSubmit,
  ...props
}) => {
  const { isDarkTheme } = useThemeMode();
  const { txStatus, total, currentActiveIndex: current } = task;

  const { status } = useLedgerStatus();
  const [
    visibleLedgerConnectModal,
    setVisibleLedgerConnectModal,
  ] = React.useState(false);
  const [ledgerErrorMessage, setLedgerErrorMessage] = React.useState('');

  React.useEffect(() => {
    const listener = (msg) => {
      const message = String(msg || '');
      setLedgerErrorMessage(message);
      if (
        isLedgerLockError(message) ||
        isLedgerConnectionRecoverableError(message)
      ) {
        setVisibleLedgerConnectModal(true);
        task.stop();

        // if (msg !== 'DISCONNECTED') {
        //   task.addRevokeTask(task.currentApprovalRef.current!, 1);
        // }
      }
    };

    eventBus.addEventListener(EVENTS.COMMON_HARDWARE.REJECTED, listener);

    return () => {
      eventBus.removeEventListener(EVENTS.COMMON_HARDWARE.REJECTED, listener);
    };
  }, []);

  const handleSubmit = useMemoizedFn(() => {
    setLedgerErrorMessage('');
    if (status === 'DISCONNECTED') {
      setLedgerErrorMessage('DISCONNECTED');
      setVisibleLedgerConnectModal(true);
      return;
    }
    onSubmit();
  });

  const directSigning = useDirectSigning();
  const setDirectSigning = useSetDirectSigning();
  const autoSigned = useRef(false);

  useDebounceEffect(
    () => {
      if (
        !autoSigned.current &&
        isMiniSignTx &&
        !disabledProcess &&
        directSigning &&
        directSubmit
      ) {
        autoSigned.current = true;
        handleSubmit();
      }
    },
    [directSigning, disabledProcess, handleSubmit, isMiniSignTx, directSubmit],
    { wait: 300 }
  );

  useDebounceEffect(
    () => {
      if (task.status === 'active' && status === 'DISCONNECTED') {
        eventBus.emit(EVENTS.COMMON_HARDWARE.REJECTED, 'DISCONNECTED');
      }
    },
    [task.status, status],
    { wait: 300 }
  );
  const { t } = useTranslation();
  const ledgerDisconnected =
    status === 'DISCONNECTED' || isLedgerDisconnectedError(ledgerErrorMessage);
  const ledgerConnectionOpening = isLedgerConnectionOpeningError(
    ledgerErrorMessage
  );
  const ledgerLocked = isLedgerLockError(ledgerErrorMessage);
  let pendingText = t('page.miniSignFooterBar.status.txSending');
  if (ledgerDisconnected || ledgerConnectionOpening) {
    pendingText = t('page.dashboard.hd.ledgerIsDisconnected');
  } else if (ledgerLocked) {
    pendingText = t('page.signFooterBar.ledger.unlockAlert');
  } else if (total > 1) {
    pendingText = t('page.miniSignFooterBar.status.txSendings', {
      current: current + 1,
      total,
    });
  }
  const renderPendingStatus = (showIcon = false) => (
    <div className="rounded-[6px] bg-r-neutral-card2 p-[14px] text-r-neutral-body text-[16px] leading-[20px] font-medium text-center flex items-center justify-center gap-2">
      {showIcon ? (
        <LedgerSVG
          width={22}
          height={22}
          viewBox="0 0 28 28"
          className="mr-6"
        />
      ) : null}
      <div>
        {pendingText}
        {ledgerDisconnected ||
        ledgerConnectionOpening ||
        ledgerLocked ? null : (
          <Dots />
        )}
      </div>
    </div>
  );

  if (!directSubmit) {
    return (
      <>
        <Popup
          size={320}
          open={visibleLedgerConnectModal}
          closable
          onCancel={() => {
            setDirectSigning(false);
            setVisibleLedgerConnectModal(false);
            // props.onCancel?.();
          }}
          title={pendingText}
          styles={{
            mask: {
              backgroundColor: 'transparent',
            },
          }}
          getContainer={getContainer}
          push={false}
        >
          <Ledger isModalContent />
        </Popup>
        {task.status === 'idle' ? (
          <>
            <ProcessActions
              account={account}
              gasLess={useGasLess}
              disabledProcess={disabledProcess}
              {...props}
              onSubmit={handleSubmit}
            >
              <div className="flex items-center gap-[8px] justify-center">
                <LedgerSVG width={22} height={22} viewBox="0 0 28 28" />
                {t('page.miniSignFooterBar.signWithLedger')}
              </div>
            </ProcessActions>

            {footer}
          </>
        ) : task.status === 'completed' ? (
          <>
            <div
              className={clsx(
                'rounded-[6px] bg-r-green-light p-[14px] text-r-green-default text-[16px] leading-[20px] font-medium',
                'flex items-center justify-center gap-[8px]'
              )}
            >
              <RcIconCheckedCC
                viewBox="0 0 20 20"
                className="text-r-green-default w-[16px] h-[16px]"
              />

              {t('page.miniSignFooterBar.status.txCreated')}
            </div>
          </>
        ) : current + 1 === total && txStatus === 'signed' ? (
          <div className="rounded-[6px] bg-r-neutral-card2 p-[14px] text-r-neutral-body text-[16px] leading-[20px] font-medium text-center">
            {t('page.miniSignFooterBar.status.txSigned')} <Dots />
          </div>
        ) : (
          renderPendingStatus()
        )}
      </>
    );
  }

  return (
    <>
      <Popup
        size={320}
        open={visibleLedgerConnectModal}
        closable
        onCancel={() => {
          setDirectSigning(false);
          setVisibleLedgerConnectModal(false);
          props.onCancel?.();
        }}
        title={pendingText}
        styles={{
          mask: {
            backgroundColor: 'transparent',
          },
        }}
        getContainer={getContainer}
      >
        <Ledger isModalContent />
      </Popup>

      {
        // task.status === 'idle' ? (
        //   <>
        //     <ProcessActions
        //       account={account}
        //       gasLess={useGasLess}
        //       {...props}
        //       onSubmit={handleSubmit}
        //     >
        //       <div className="flex items-center gap-[8px] justify-center">
        //         <LedgerSVG width={22} height={22} viewBox="0 0 28 28" />
        //         {t('page.miniSignFooterBar.signWithLedger')}
        //       </div>
        //     </ProcessActions>

        //     {footer}
        //   </>
        // ) :

        task.status === 'completed' ? (
          <>
            <div
              className={clsx(
                'rounded-[6px] bg-r-green-light p-[14px] text-r-green-default text-[16px] leading-[20px] font-medium',
                'flex items-center justify-center gap-[8px]'
              )}
            >
              <RcIconCheckedCC
                viewBox="0 0 20 20"
                className="text-r-green-default w-[16px] h-[16px]"
              />

              {t('page.miniSignFooterBar.status.txCreated')}
            </div>
          </>
        ) : current + 1 === total && txStatus === 'signed' ? (
          <div className="rounded-[6px] bg-r-neutral-card2 p-[14px] text-r-neutral-body text-[16px] leading-[20px] font-medium text-center">
            {t('page.miniSignFooterBar.status.txSigned')} <Dots />
          </div>
        ) : (
          renderPendingStatus(true)
        )
      }
    </>
  );
};
