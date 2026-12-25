import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Approval } from 'background/service/notification';
import { openTerminalInTab, useWallet, useApproval } from 'ui/utils';
import { IExtractFromPromise } from '@/ui/utils/type';
import { ApprovalUtilsProvider } from './hooks/useApprovalUtils';
import { useSecurityEngineStore } from '@/ui/state/securityEngine';
import * as ApprovalComponent from './components';

import './style.css';
import clsx from 'clsx';
import { useEventBusListener } from '@/ui/hooks/useEventBusListener';
import { EVENTS, KEYRING_CLASS } from '@/constant';

const Approval: React.FC<{
  className?: string;
}> = ({ className }) => {
  const navigate = useNavigate();
  // const [account, setAccount] = useState('');
  const wallet = useWallet();
  const [getApproval] = useApproval(null);
  type IApproval = Exclude<
    IExtractFromPromise<ReturnType<typeof getApproval>>,
    void
  >;
  const [approval, setApproval] = useState<IApproval | null>(null);
  const resetCurrentTx = useSecurityEngineStore(
    (state) => state.resetCurrentTx
  );

  const init = async () => {
    const approval = await getApproval();
    if (!approval) {
      navigate('/', { replace: true });
      return null;
    }

    // Fail closed: 'Unlock' (and any other ApprovalKind not in the UI dispatch
    // barrel) can reach here as currentApproval via unrelated races (queue
    // advancement, a cross-window unlock broadcast) — reject it by the exact
    // ref just read rather than rendering <undefined/> below.
    if (!ApprovalComponent[approval.data.approvalComponent]) {
      await wallet.rejectApprovalFor({
        approval: {
          id: approval.id,
          component: approval.data.approvalComponent,
        },
      });
      navigate('/', { replace: true });
      return null;
    }

    // "忽略所有" 只允许作用于当前审批, 不能在同窗口排队切换时残留到下一笔
    resetCurrentTx();
    setApproval(approval);
    document.title = 'Rabby Wallet Notification';
    const account = approval.data.account || (await wallet.getCurrentAccount());
    if (!account) {
      // Trusted loading boundary: rejects the exact approval just read, not whatever's current later.
      wallet.rejectApprovalFor({
        approval: {
          id: approval.id,
          component: approval.data.approvalComponent,
        },
      });
      return;
    }
  };

  useEffect(() => {
    init();
  }, []);

  useEventBusListener(EVENTS.RELOAD_APPROVAL, init);

  if (!approval) return <></>;
  const { data } = approval;
  const { approvalComponent, params, origin, account } = data;
  const CurrentApprovalComponent = ApprovalComponent[approvalComponent];
  const typedDataMethod =
    approvalComponent === 'SignTypedData' ? params?.method : undefined;
  const unsupportedHardwareTypedData =
    typedDataMethod === 'eth_signTypedData' ||
    typedDataMethod === 'eth_signTypedData_v1'
      ? account?.type !== KEYRING_CLASS.PRIVATE_KEY &&
        account?.type !== KEYRING_CLASS.MNEMONIC
      : typedDataMethod === 'eth_signTypedData_v3'
      ? account?.type === KEYRING_CLASS.HARDWARE.LEDGER ||
        account?.type === KEYRING_CLASS.HARDWARE.BITBOX02
      : false;
  const canHandoff =
    approval.id &&
    origin &&
    !params?.session?.isFromRabby &&
    !unsupportedHardwareTypedData &&
    (approvalComponent === 'SignText' ||
      approvalComponent === 'SignTypedData' ||
      approvalComponent === 'SignTx');

  const openTerminal = async (options?: { securityBlocked?: boolean }) => {
    const result = await wallet.handoffApprovalToTerminal({
      approvalId: approval.id,
      approvalComponent,
      ...(options?.securityBlocked ? { securityBlocked: true } : {}),
    });
    if (!result) {
      // An immediately blocked request may have advanced the popup queue.
      await init();
      return false;
    }
    try {
      await openTerminalInTab(result.route);
      return true;
    } catch {
      try {
        await wallet.cancelTerminalSigningRequest(result.requestId);
      } finally {
        window.close();
      }
      return false;
    }
  };

  return (
    <div className={clsx('approval', className)}>
      {approval && (
        <ApprovalUtilsProvider
          onOpenTerminal={canHandoff ? openTerminal : undefined}
        >
          <CurrentApprovalComponent
            key={approval.id}
            approvalId={approval.id}
            params={params}
            origin={origin}
            account={account}
            // requestDefer={requestDefer}
          />
        </ApprovalUtilsProvider>
      )}
    </div>
  );
};

export default Approval;
