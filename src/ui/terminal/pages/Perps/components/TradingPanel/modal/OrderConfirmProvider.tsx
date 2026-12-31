import React from 'react';
import { useMemoizedFn } from 'ahooks';
import { useWallet } from '@/ui/utils';
import type { PerpsOrderConfirmType } from '@/constant/perps';
import { useAccountStore } from '@/ui/state/account';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { assertCurrentSDK, getTerminalPerpsSDK } from '../../../sdk';
import { useTerminalPerpsStore as store } from '../../../store';
import { terminalPerpsToast as toast } from '../../PerpsToast';
import { OrderConfirmModal, OrderConfirmModalProps } from './OrderConfirmModal';
export type OrderConfirmGateType = PerpsOrderConfirmType | 'scale';

/** Everything `OrderConfirmModal` needs that the provider can't derive itself. */
export type OrderConfirmContent = Pick<
  OrderConfirmModalProps,
  'title' | 'titleSuffix' | 'sections' | 'children' | 'confirmText'
>;

export interface RequestConfirmParams {
  type: OrderConfirmGateType;
  /**
   * Built lazily at click time so callers can read the latest form state
   * without memoising a whole modal payload on every keystroke.
   */
  content: () => OrderConfirmContent;
  /** Copy for the opt-out row. Ignored when `type` is `scale`. */
  dontShowAgainText?: string;
  /** Return the exchange promise so cancellation stays locked until settlement. */
  submit: () => void | Promise<unknown>;
}

const isPositionAction = (type: OrderConfirmGateType) =>
  type === 'closeMarket' || type === 'closeLimit' || type === 'tpsl';
interface PendingConfirm {
  type: OrderConfirmGateType;
  content: OrderConfirmContent;
  dontShowAgainText?: string;
  submit: () => void | Promise<unknown>;
}

type RequestConfirm = (params: RequestConfirmParams) => void | Promise<unknown>;

const OrderConfirmContext = React.createContext<RequestConfirm | null>(null);

export class ValidationReportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationReportedError';
  }
}

export function OrderConfirmProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const wallet = useWallet();
  const [pending, setPending] = React.useState<PendingConfirm | null>(null);
  const [dontShowAgain, setDontShowAgain] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const busy = React.useRef(false);
  const account = store((s) => s.currentAccount);
  const coin = store((s) => s.selectedCoin);
  const globalAccount = useAccountStore((s) => s.currentAccount);
  const unlocked = useWalletStatusStore((s) => s.isUnlocked);
  const login = store((s) => s.isLogin);
  const permission = store((s) => s.hasPermission);
  const reduceOnly = store((s) => s.reduceOnly);
  const active = React.useRef<PendingConfirm | null>(null);
  function reset() {
    active.current = null;
    setPending(null);
  }
  const type = store((s) => s.orderType);
  const slippage = store((s) => s.marketSlippage);

  React.useLayoutEffect(() => {
    reset();
  }, [account, globalAccount, unlocked, login, permission]);
  React.useLayoutEffect(() => {
    if (active.current && !isPositionAction(active.current.type)) reset();
  }, [coin, type, slippage, reduceOnly]);
  const requestConfirm: RequestConfirm = useMemoizedFn(
    (params: RequestConfirmParams) => {
      const position = isPositionAction(params.type);
      if (
        active.current ||
        busy.current ||
        !account ||
        !login ||
        !unlocked ||
        (!permission && !position && !reduceOnly)
      )
        return;
      const sdk = getTerminalPerpsSDK();
      let consumed = false;
      const submit = async () => {
        if (consumed || busy.current) return;
        consumed = true;
        busy.current = true;
        setSubmitting(true);
        try {
          assertCurrentSDK(sdk);
          const state = store.getState();
          if (
            !state.isLogin ||
            permission !== state.hasPermission ||
            !useWalletStatusStore.getState().isUnlocked ||
            globalAccount !== useAccountStore.getState().currentAccount ||
            account !== state.currentAccount ||
            (!position &&
              (reduceOnly !== state.reduceOnly ||
                coin !== state.selectedCoin ||
                type !== state.orderType ||
                !Object.is(slippage, state.marketSlippage)))
          )
            throw new Error('Trading session changed');
          await params.submit();
          assertCurrentSDK(sdk);
        } catch (e) {
          if (!(e instanceof ValidationReportedError)) toast.error(e);
        } finally {
          busy.current = false;
          reset();
          setSubmitting(false);
        }
      };
      if (
        params.type !== 'scale' &&
        store.getState().orderConfirmations[params.type] === false
      )
        return submit();
      setDontShowAgain(false);
      active.current = {
        type: params.type,
        content: params.content(),
        dontShowAgainText: params.dontShowAgainText,
        submit,
      };
      setPending(active.current);
    }
  );
  const handleConfirm = () => {
    if (!pending || pending !== active.current || busy.current) return;
    const key = pending.type;
    if (dontShowAgain && key !== 'scale') {
      const before = store.getState().orderConfirmations;
      const next = { ...before, [key]: false };
      store.setState({ orderConfirmations: next });
      void wallet.setPerpsOrderConfirmation(key, false).catch((error) => {
        if (store.getState().orderConfirmations === next)
          store.setState({ orderConfirmations: before });
        toast.error(error);
      });
    }
    void pending.submit();
  };
  return (
    <OrderConfirmContext.Provider value={requestConfirm}>
      {children}
      {pending && (
        <OrderConfirmModal
          {...pending.content}
          loading={submitting}
          onConfirm={handleConfirm}
          onCancel={() => {
            if (!busy.current) reset();
          }}
          dontShowAgain={
            pending.type !== 'scale' && pending.dontShowAgainText
              ? {
                  checked: dontShowAgain,
                  onChange: setDontShowAgain,
                  text: pending.dontShowAgainText,
                }
              : undefined
          }
        />
      )}
    </OrderConfirmContext.Provider>
  );
}
export const useOrderConfirm = (): RequestConfirm => {
  const requestConfirm = React.useContext(OrderConfirmContext);
  if (!requestConfirm) {
    throw new Error('useOrderConfirm must be used inside OrderConfirmProvider');
  }
  return requestConfirm;
};
