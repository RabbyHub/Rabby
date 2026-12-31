import React, { useMemo, useState } from 'react';
import { Skeleton } from 'antd';
import { useRequest } from 'ahooks';
import BigNumber from 'bignumber.js';
import { formatUnits, parseUnits } from 'ethers/lib/utils';
import { useTranslation } from 'react-i18next';

import {
  ERC4626_ABI,
  buildErc4626DepositTx,
  buildErc4626RedeemTx,
  getErc4626PoolEntry,
} from '@rabby-wallet/staking-sdk';
import type { StakingPool as SdkStakingPool } from '@rabby-wallet/staking-sdk';

import type { Account } from '@/background/service/preference';
import { useWallet } from '@/ui/utils';

import {
  ActionFooter,
  ActionSheet,
  AmountInput,
  PercentPicker,
  ReceivePreview,
  ReceiveRow,
  loadSheetToken,
  usdText,
} from './ActionSheet';
import type { StakingPool } from '../types';
import { useStakingSubmit } from '../hooks/useStakingSubmit';
import {
  formatStakingAmount,
  formatStakingUsd,
  isStakingAmountPrecisionExceeded,
} from '../utils/format';
import { readStakingContract } from '../utils/tx';

const toBigInt = (value: string) => {
  try {
    return BigInt(value || '0');
  } catch {
    return 0n;
  }
};

export const Erc4626ActionModal = ({
  action,
  pool,
  account,
  onCancel,
  onSubmitted,
}: {
  action: 'deposit' | 'withdraw';
  pool: StakingPool;
  account: Account;
  onCancel: () => void;
  onSubmitted: (payload: { hash: string }) => void;
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const deposit = action === 'deposit';
  const [amount, setAmount] = useState('');
  const [percent, setPercent] = useState(100);
  const sdkPool = (pool as unknown) as SdkStakingPool;
  const entry = useMemo(() => {
    try {
      return getErc4626PoolEntry(sdkPool);
    } catch {
      return null;
    }
  }, [sdkPool]);
  const asset = pool.tokens.supplies[0];
  const assetId = entry?.asset || asset?.id;
  const submitter = useStakingSubmit({ account, pool, action });
  const { label, submitting } = submitter;
  const disabledReason = entry
    ? submitter.disabledReason
    : t('page.staking.actionModal.unsupportedPool');
  const readVault = (functionName: string, args: unknown[]) =>
    readStakingContract({
      wallet,
      chainServerId: pool.chain_id,
      account,
      address: entry!.vault,
      abi: ERC4626_ABI,
      functionName,
      args,
    }).then((value) => String(value || 0));

  const { data: token, loading: tokenLoading } = useRequest(
    () =>
      loadSheetToken(wallet, account.address, pool.chain_id, asset, assetId!),
    { ready: !!assetId, refreshDeps: [account.address, assetId, pool.chain_id] }
  );
  const decimals = token?.decimals ?? asset?.decimals ?? 18;
  const balance = token?.balance ?? '0';
  const price = token?.price ?? asset?.price;
  const icon = token?.token ?? asset;

  const { data: maxRedeem, loading: maxRedeemLoading } = useRequest(
    async () => {
      if (!entry) {
        throw new Error(t('page.staking.actionModal.unsupportedErc4626Pool'));
      }
      return readVault('maxRedeem', [account.address]);
    },
    {
      ready: !deposit,
      refreshDeps: [account.address, action, entry?.vault, pool.chain_id],
    }
  );
  const shares = (
    (toBigInt(maxRedeem || '0') * BigInt(percent)) /
    100n
  ).toString();

  // Each slider step re-quotes; a debounce would leave the preview stale.
  const { data: preview, loading: previewLoading } = useRequest(
    async () =>
      BigInt(shares) > 0n ? readVault('previewRedeem', [BigInt(shares)]) : '0',
    {
      ready: !deposit && !!entry,
      refreshDeps: [
        account.address,
        action,
        entry?.vault,
        pool.chain_id,
        shares,
      ],
    }
  );

  const amountBn = new BigNumber(amount || '0');
  const balanceBn = new BigNumber(balance || '0');
  const precisionExceeded = isStakingAmountPrecisionExceeded(amount, decimals);
  const overBalance = amountBn.gt(balanceBn);
  const withdrawInvalid =
    !deposit && (BigInt(shares) <= 0n || toBigInt(preview || '0') <= 0n);
  const canSubmit =
    !disabledReason &&
    (deposit
      ? !!amount &&
        amountBn.isFinite() &&
        amountBn.gt(0) &&
        !precisionExceeded &&
        !(balanceBn.isFinite() && overBalance)
      : !previewLoading && !withdrawInvalid);
  const error =
    disabledReason ||
    (deposit
      ? overBalance &&
        t('page.staking.actionModal.insufficientBalance', {
          symbols: asset?.symbol || t('page.staking.actionModal.tokenFallback'),
        })
      : withdrawInvalid &&
        percent > 0 &&
        maxRedeem !== undefined &&
        preview !== undefined &&
        !maxRedeemLoading &&
        !previewLoading &&
        t('page.staking.actionModal.noWithdrawablePosition')) ||
    undefined;
  const received = formatUnits(preview || '0', decimals);
  const previewPending = previewLoading && preview === undefined;

  const handleSubmit = () => {
    if (!canSubmit) {
      return;
    }
    submitter.submit(
      (evmChainId) => {
        if (!entry) {
          throw new Error(t('page.staking.actionModal.unsupportedErc4626Pool'));
        }
        const common = {
          pool: sdkPool,
          from: account.address,
          receiver: account.address,
          evmChainId,
        };
        return deposit
          ? buildErc4626DepositTx({
              ...common,
              assets: parseUnits(amount, decimals).toString(),
            })
          : buildErc4626RedeemTx({ ...common, shares, owner: account.address });
      },
      (hash) => onSubmitted({ hash })
    );
  };

  return (
    <ActionSheet title={label} height={deposit ? 258 : 408} onBack={onCancel}>
      {tokenLoading || (!deposit && maxRedeemLoading) ? (
        <div className="px-20 py-24">
          <Skeleton active paragraph={{ rows: 2 }} title={false} />
        </div>
      ) : (
        <>
          {deposit ? (
            <AmountInput
              value={amount}
              decimals={decimals}
              onChange={setAmount}
              onMax={() => setAmount(balance || '')}
              token={icon}
              chain={pool.chain_id}
              balance={formatStakingAmount(balance || '0')}
              usd={usdText(amount, price)}
              error={overBalance || precisionExceeded}
            />
          ) : (
            <div className="px-20">
              <PercentPicker percent={percent} onChange={setPercent} />
              <ReceivePreview>
                <ReceiveRow
                  token={icon}
                  chain={pool.chain_id}
                  amount={
                    previewPending
                      ? '-'
                      : `${formatStakingAmount(received)} ${
                          asset?.symbol || ''
                        }`
                  }
                  usd={
                    previewPending
                      ? '-'
                      : formatStakingUsd(
                          new BigNumber(received || 0)
                            .multipliedBy(price || 0)
                            .toNumber()
                        )
                  }
                />
              </ReceivePreview>
            </div>
          )}
          <ActionFooter
            error={error}
            label={label}
            disabled={!canSubmit}
            loading={submitting}
            onSubmit={handleSubmit}
          />
        </>
      )}
    </ActionSheet>
  );
};
