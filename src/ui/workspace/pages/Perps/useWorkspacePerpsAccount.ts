import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMemoizedFn } from 'ahooks';
import type { Account } from '@/background/service/preference';
import { KEYRING_CLASS } from '@/constant';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { useWallet } from '@/ui/utils';
import { usePerpsProState } from '@/ui/views/DesktopPerps/hooks/usePerpsProState';
import {
  applyPerpsSigner,
  getPerpsSDK,
  initPerpsAgentAccount,
  isSelfSignPerpsAccount,
} from '@/ui/views/Perps/sdkManager';
import { checkSelfSignBuilderFee } from '@/ui/views/Perps/utils';

export type WorkspacePerpsAccountStatus = 'binding' | 'ready' | 'failed';

const isReadOnlyAccount = (account: Account) =>
  account.type === KEYRING_CLASS.WATCH || account.type === KEYRING_CLASS.GNOSIS;

/**
 * Makes the header's current address the Perps account, the way Perps Pro
 * restores its account on open: the stored agent wallet (or the address's own
 * key for private-key and seed-phrase addresses) is installed without asking
 * for a signature; any approval still missing is asked for on the first
 * trade. Watch and Safe addresses are shown read-only, with no signer at all.
 *
 * Switches run one at a time and only the latest address is bound, so the
 * signer never belongs to an address other than the one shown.
 */
export const useWorkspacePerpsAccount = () => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();
  const { logout, ensureLoginApproveSign } = usePerpsProState();
  const account = useRabbySelector((state) => state.account.currentAccount);

  const [state, setState] = useState<{
    key: string | null;
    status: WorkspacePerpsAccountStatus;
  }>({ key: null, status: 'binding' });
  const [attempt, setAttempt] = useState(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef(0);

  /** Reads the address with no signer: the SDK can't sign any action. */
  const bindReadOnly = useMemoizedFn(async (target: Account) => {
    const sdk = getPerpsSDK();
    sdk.setExternalSign(undefined);
    sdk.initAccount(target.address);
    dispatch.perps.setCurrentPerpsAccount(target);
    await dispatch.perps.loginPerpsAccount({ account: target, isPro: true });
    dispatch.perps.setAccountNeedApproveAgent(false);
    dispatch.perps.setAccountNeedApproveBuilderFee(false);
  });

  const bind = useMemoizedFn(
    async (
      target: Account,
      isStale: () => boolean
    ): Promise<WorkspacePerpsAccountStatus | null> => {
      // Ends the previous address's session: its subscriptions, its data and
      // any approval flow still waiting for a signature.
      logout(target.address);
      dispatch.perps.resetProAccountInfo();
      dispatch.perps.resetTradingState();
      try {
        if (isReadOnlyAccount(target)) {
          await bindReadOnly(target);
        } else if (isSelfSignPerpsAccount(target.type)) {
          await applyPerpsSigner(target, wallet);
          if (isStale()) return null;
          dispatch.perps.setCurrentPerpsAccount(target);
          await dispatch.perps.loginPerpsAccount({
            account: target,
            isPro: true,
          });
          if (isStale()) return null;
          checkSelfSignBuilderFee();
        } else {
          const {
            vault,
            agentAddress,
          } = await wallet.getOrCreatePerpsAgentWallet(target.address);
          if (isStale()) return null;
          initPerpsAgentAccount(target.address, vault, agentAddress);
          dispatch.perps.setCurrentPerpsAccount(target);
          await dispatch.perps.loginPerpsAccount({
            account: target,
            isPro: true,
          });
          if (isStale()) return null;
          await ensureLoginApproveSign(target, agentAddress);
        }
        if (isStale()) return null;
        await dispatch.perps.fetchMarketData(undefined);
        if (isStale()) return null;
        dispatch.perps.setInitialized(true);
        return 'ready';
      } catch (error) {
        console.error('[workspace perps] account setup failed', error);
        if (isStale()) return null;
        // Still show the address, read-only, so a failed setup never leaves
        // a half-installed signer behind.
        try {
          await bindReadOnly(target);
          if (isStale()) return null;
          await dispatch.perps.fetchMarketData(undefined);
        } catch (readError) {
          console.error('[workspace perps] read-only setup failed', readError);
        }
        if (isStale()) return null;
        dispatch.perps.setInitialized(true);
        return 'failed';
      }
    }
  );

  const accountKey = account
    ? `${account.type}:${account.brandName}:${account.address.toLowerCase()}`
    : null;

  useEffect(() => {
    if (!account || !accountKey) return;
    const id = ++latest.current;
    const isStale = () => latest.current !== id;
    setState({ key: accountKey, status: 'binding' });
    queue.current = queue.current
      .then(async () => {
        if (isStale()) return;
        const status = await bind(account, isStale);
        if (status && !isStale()) {
          setState({ key: accountKey, status });
        }
      })
      // Keep the queue going for the next address.
      .catch((error) => {
        console.error('[workspace perps] account switch failed', error);
      });
    return () => {
      // A newer address, a retry or leaving the page makes this one stale.
      latest.current += 1;
    };
    // `account` is read through `accountKey`, which identifies it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountKey, attempt, bind]);

  const retry = useMemoizedFn(() => setAttempt((n) => n + 1));

  const status: WorkspacePerpsAccountStatus =
    accountKey && state.key === accountKey ? state.status : 'binding';

  let viewOnlyReason: string | null = null;
  if (status === 'binding') {
    viewOnlyReason = t('page.workspace.perps.switching');
  } else if (account?.type === KEYRING_CLASS.WATCH) {
    viewOnlyReason = t('page.workspace.perps.viewOnly.watch');
  } else if (account?.type === KEYRING_CLASS.GNOSIS) {
    viewOnlyReason = t('page.workspace.perps.viewOnly.safe');
  } else if (status === 'failed') {
    viewOnlyReason = t('page.workspace.perps.viewOnly.failed');
  }

  return { account, status, viewOnlyReason, retry };
};
