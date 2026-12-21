import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import type { Account } from '@/background/service/preference';
import { ReactComponent as RcIconBack } from '@/ui/assets/icon-back-cc.svg';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';
import { accountActions } from '@/ui/state/account';
import { gasAccountActions, useGasAccountStore } from '@/ui/state/gasAccount';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { supportedHardwareDirectSign } from '@/ui/hooks/useMiniApprovalDirectSign';
import { isSameAccount } from '@/utils/account';
import { waitForLocalMainnetList } from '@/utils/chain';
import { formatGasAccountUsdValueV2, formatUsdValue } from '@/ui/utils/number';
import {
  useGasAccountInfo,
  useGasAccountMethods,
  useGasAccountSign,
  useGasAccountRefresh,
  useGasAccountHistoryRefresh,
} from '@/ui/views/GasAccount/hooks';
import { GasAccountHistoryRefreshIdProvider } from '@/ui/views/GasAccount/hooks/context';
import { AccountSwitcher } from './AccountSwitcher';
import { Records } from './Records';
import { Deposit } from './Deposit';
import { Withdraw } from './Withdraw';
import { useGasBalance } from './balance';

export default function GasAccount() {
  const { t } = useTranslation();
  const unlocked = useWalletStatusStore(
    (s) => s.isInitialized && s.isBooted && s.isUnlocked
  );
  return (
    <section className="min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-24 font-term text-term-body-14 text-term-title-1">
      {unlocked ? <AccountPage /> : t('page.terminal.gas.locked')}
    </section>
  );
}

function AccountPage() {
  const { t } = useTranslation();
  const current = useCurrentAccount();
  useSyncCurrentAccount();
  const {
    allSortedAccountList,
    fetchAllAccounts,
    loadingAccounts,
  } = useAccounts();
  const {
    account,
    accountId,
    autoLoginAccount,
    pendingHardwareAccount,
    sig,
  } = useGasAccountSign();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchAllAccounts();
    Promise.all([
      waitForLocalMainnetList(),
      accountActions.getCurrentAccountAsync(),
      gasAccountActions.discoverRuntimeState(),
    ])
      .then(() => {
        if (alive) setReady(true);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [fetchAllAccounts]);
  if (failed) return <div role="alert">{t('global.failed')}</div>;
  if (!ready || (loadingAccounts && !allSortedAccountList.length))
    return <div>{t('global.Loading')}</div>;
  // A valid Gas Account can outlive its local keyring. The payment wallet
  // is resolved independently from the selected token in Deposit.
  const signedIn = !!(sig && accountId);
  const selected = signedIn
    ? account
    : pendingHardwareAccount || autoLoginAccount;
  const key = [
    signedIn ? accountId : undefined,
    selected?.address,
    selected?.type,
    selected?.brandName,
    current?.address,
    current?.type,
    current?.brandName,
  ].join(':');
  return (
    <GasAccountHistoryRefreshIdProvider>
      <Workspace
        key={key}
        account={selected}
        accountId={signedIn ? accountId : undefined}
        sig={signedIn ? sig : undefined}
        busy={busy}
        setBusy={setBusy}
      />
    </GasAccountHistoryRefreshIdProvider>
  );
}

function Workspace({
  account,
  accountId,
  sig,
  busy,
  setBusy,
}: {
  account?: Account;
  accountId?: string;
  sig?: string;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const { login: loginGasAccount } = useGasAccountMethods();
  const [withdrawSession, setWithdrawSession] = useState<{ sig?: string }>();
  const withdrawing = !!withdrawSession && withdrawSession.sig === sig;
  const { refresh } = useGasAccountRefresh();
  const { refreshHistory } = useGasAccountHistoryRefresh();
  const { value } = useGasAccountInfo({ enabled: !!sig });
  const preview = useGasBalance(accountId || account?.address);
  const info =
    accountId && value?.account.id?.toLowerCase() === accountId.toLowerCase()
      ? value.account
      : undefined;
  const balance = info?.balance ?? preview.data?.account.balance;
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const canContinue = () =>
    active.current &&
    useWalletStatusStore.getState().isUnlocked &&
    useGasAccountStore.getState().sig === sig;
  const login = async (next: Account) => {
    if (
      busy ||
      !canContinue() ||
      (sig && account && isSameAccount(account, next))
    )
      return;
    setBusy(true);
    try {
      // The popup's hardware mini signer requires a PortalHost. The terminal
      // uses the existing background approval window for those devices.
      const signature = supportedHardwareDirectSign(next.type)
        ? await wallet.signGasAccount(next)
        : await loginGasAccount(next);
      if (!signature) throw new Error('Login cancelled');
      await gasAccountActions.syncState();
    } catch {
      message.error(t('page.gasAccount.loginFailed'));
    } finally {
      setBusy(false);
    }
  };
  const onSuccess = () => {
    setWithdrawSession(undefined);
    refresh();
    refreshHistory();
  };
  const actions = { busy, setBusy, onSuccess, canContinue };
  const withdrawable = info?.withdrawable_balance;
  const displayedBalance = withdrawing ? withdrawable : balance;
  return (
    <>
      <div className="mb-24 flex flex-wrap items-center gap-16">
        <div className="flex items-center gap-8">
          {withdrawing && (
            <button
              type="button"
              aria-label={t('global.back')}
              title={t('global.back')}
              disabled={busy}
              onClick={() => setWithdrawSession(undefined)}
              className="-ml-6 grid h-32 w-32 shrink-0 place-items-center rounded-term-element hover:bg-term-card-bg-small focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:text-term-text-foot"
            >
              <RcIconBack className="h-20 w-20" />
            </button>
          )}
          <h1 className="text-term-title-20 font-bold text-term-title-1">
            {t(
              withdrawing
                ? 'page.terminal.gas.withdraw'
                : 'page.terminal.more.gasAccount'
            )}
          </h1>
        </div>
        {!withdrawing && (
          <button
            type="button"
            className="text-term-caption-2 font-medium text-term-brand-default hover:underline"
            onClick={() => setWithdrawSession({ sig })}
          >
            {t('page.terminal.gas.withdraw')}
          </button>
        )}
        <div className="ml-auto min-w-0 max-w-full">
          <AccountSwitcher
            account={account}
            accountId={accountId}
            balance={balance}
            disabled={busy}
            onSelect={login}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 max-[1100px]:grid-cols-1">
        <div
          className={cn(
            'flex min-w-0 flex-col pr-32 max-[1100px]:pr-0',
            withdrawing ? 'gap-24' : 'gap-16'
          )}
        >
          <div className="rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large px-20 py-16">
            <div className="mb-6 text-term-caption-1 text-term-text-body">
              {t(
                withdrawing
                  ? 'page.terminal.gas.available'
                  : 'page.gasAccount.gasBalance'
              )}
            </div>
            <div className="text-term-data-36 font-bold">
              {displayedBalance == null
                ? '—'
                : withdrawing
                ? formatGasAccountUsdValueV2(displayedBalance)
                : formatUsdValue(displayedBalance)}
            </div>
          </div>
          {!sig && account ? (
            <button
              type="button"
              disabled={busy}
              className="min-h-[44px] w-full rounded-term-element bg-term-brand-default font-medium hover:opacity-90 disabled:bg-term-brand-disable"
              onClick={() => login(account)}
            >
              {busy ? t('global.Loading') : t('page.terminal.gas.login')}
            </button>
          ) : withdrawing ? (
            sig && accountId ? (
              <Withdraw
                address={accountId}
                sig={sig}
                balance={withdrawable}
                {...actions}
              />
            ) : (
              <span className="text-term-text-body">
                {t('page.gasAccount.switchAccount')}
              </span>
            )
          ) : (
            <Deposit gasAccountId={accountId} {...actions} />
          )}
        </div>
        <div className="flex min-h-0 min-w-0 flex-col border-l border-solid border-term-line pl-32 max-[1100px]:mt-24 max-[1100px]:border-l-0 max-[1100px]:pl-0">
          <h2 className="mb-12 text-term-body-16 font-bold text-term-title-1">
            {t('page.terminal.gas.records')}
          </h2>
          {sig ? (
            <Records onRetry={refreshHistory} />
          ) : (
            <span className="text-term-text-foot">—</span>
          )}
        </div>
      </div>
    </>
  );
}
