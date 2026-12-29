import React, { useState } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import type { StakingTxBuildResult } from '@rabby-wallet/staking-sdk';
import type { Tx } from '@rabby-wallet/rabby-api/dist/types';

import type { Account } from '@/background/service/preference';
import { MINI_SIGN_ERROR } from '@/ui/component/MiniSignV2/state/SignatureManager';
import { IconWithChain } from '@/ui/component/TokenWithChain';
import { supportedDirectSign } from '@/ui/hooks/useMiniApprovalDirectSign';
import { useMiniSigner } from '@/ui/hooks/useSigner';
import { useWallet } from '@/ui/utils';
import { findChainByServerID } from '@/utils/chain';

import type { StakingPool } from '../types';
import { buildStakingTxs } from '../utils/tx';

/**
 * Builds a staking action's txs (approvals first), signs them with MiniSign,
 * falling back to one full signing per tx, and hands back the main tx hash.
 * A cancel in MiniSign ends quietly; any other failure shows `submitFailed`.
 */
export const useStakingSubmit = ({
  account,
  pool,
  action,
}: {
  account: Account | null | undefined;
  pool: StakingPool | undefined;
  action: 'deposit' | 'withdraw' | 'claim';
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const chainServerId = pool?.chain_id || 'eth';
  const label = {
    deposit: t('page.staking.actions.deposit'),
    withdraw: t('page.staking.actions.withdraw'),
    claim: t('page.staking.actions.claim'),
  }[action];
  const actionState = pool?.actions?.[action];
  const disabledReason = !findChainByServerID(chainServerId)
    ? t('page.staking.actionModal.unsupportedChain')
    : actionState?.is_supported !== true
      ? actionState?.reason || t('page.staking.actionModal.unavailable')
      : undefined;
  const { openUI, resetGasStore, close } = useMiniSigner({
    account,
    chainServerId,
    autoResetGasStoreOnChainChange: true,
  });
  const [submitting, setSubmitting] = useState(false);

  const sign = async (txs: Tx[]) => {
    const ga = { category: 'Staking', source: 'Staking', trigger: label };
    const runFullSign = async () => {
      const hashes: string[] = [];
      for (const tx of txs) {
        hashes.push(
          await wallet.sendRequest<string>({
            method: 'eth_sendTransaction',
            params: [tx],
            $ctx: { ga },
          })
        );
      }
      return hashes;
    };

    if (!supportedDirectSign(account?.type || '')) {
      return runFullSign();
    }
    resetGasStore();
    close();
    try {
      return await openUI({
        txs,
        ga,
        title: (
          <div className="flex flex-col items-center w-full justify-center mb-[-6px]">
            <div className="flex items-center justify-center w-full">
              <IconWithChain
                iconUrl={pool?.protocol.logo_url}
                chainServerId={chainServerId}
                width="24px"
                height="24px"
                isShowChainTooltip
              />
              <div className="ml-[8px] font-medium text-[20px] text-r-neutral-title-1">
                {label}
              </div>
            </div>
          </div>
        ),
        showSimulateChange: true,
        disableSignBtn: false,
      });
    } catch (error) {
      if (error === MINI_SIGN_ERROR.USER_CANCELLED) {
        throw error;
      }
      return runFullSign();
    }
  };

  const submit = async (
    build: (
      evmChainId: number
    ) => StakingTxBuildResult | Promise<StakingTxBuildResult>,
    onSubmitted: (hash: string) => void
  ) => {
    if (!account || !pool || submitting) {
      return;
    }
    setSubmitting(true);
    try {
      const chain = findChainByServerID(pool.chain_id);
      if (!chain) {
        throw new Error(t('page.staking.actionModal.unsupportedChain'));
      }
      const txs = await buildStakingTxs({
        wallet,
        chainServerId: pool.chain_id,
        evmChainId: chain.id,
        account,
        buildResult: await build(chain.id),
      });
      const hash = (await sign(txs)).filter(Boolean).slice(-1)[0];
      if (hash) {
        setSubmitting(false);
        onSubmitted(hash);
        return;
      }
    } catch (error) {
      if (
        error !== MINI_SIGN_ERROR.USER_CANCELLED &&
        error !== MINI_SIGN_ERROR.CANT_PROCESS
      ) {
        console.error('staking action error', error);
        message.error(
          t('page.staking.actionModal.submitFailed', {
            action: label.toLowerCase(),
          })
        );
      }
    }
    setSubmitting(false);
  };

  return { label, disabledReason, submitting, submit };
};
