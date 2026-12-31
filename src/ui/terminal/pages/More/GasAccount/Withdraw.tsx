import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { message } from 'antd';
import { useQuery } from '@tanstack/react-query';
import BigNumber from 'bignumber.js';
import type { RechargeChainItem } from '@rabby-wallet/rabby-api/dist/types';
import type { Chain } from '@/types/chain';
import {
  SelectorDialog,
  SelectorOption,
  SelectorStatus,
} from '../../../components/SelectorDialog';
import { createQueryKey } from '@/ui/query';
import { useAccountToDisplayStore } from '@/ui/state/accountToDisplay';
import { useWallet } from '@/ui/utils/WalletContext';
import { formatUsdValue } from '@/ui/utils/number';
import { findChainByServerID } from '@/utils/chain';
import { PickerField } from '../../../components/PickerField';
import { AccountLabel } from '../../../components/AccountLabel';
import { AddressPicker } from '../../../components/AddressPicker';
import { PickerPlaceholder } from './PickerPlaceholder';
import { ValuePlaceholder } from '../../../components/ValuePlaceholder';
import { AskHint } from '../../../feedback/AskHint';
import { asking } from '../../../feedback/asking';
import { submitWithdrawal, withdrawal } from './transactions';

const usd = (value: number) => formatUsdValue(value, BigNumber.ROUND_DOWN);

export function Withdraw({
  address,
  sig,
  balance,
  busy,
  setBusy,
  onSuccess,
  canContinue,
}: {
  address: string;
  sig: string;
  balance?: number;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSuccess: () => void;
  canContinue: () => boolean;
}) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const accounts = useAccountToDisplayStore((s) => s.accountsList);
  const [picker, setPicker] = useState<'address' | 'network'>();
  const [recipient, setRecipient] = useState('');
  const [network, setNetwork] = useState('');
  // Never include the login signature in a cache key. This query belongs
  // to the mounted session only and is discarded on exit.
  const [session] = useState(() => ({ id: crypto.randomUUID(), sig }));
  const limits = useQuery({
    queryKey: createQueryKey(
      'gasAccountWithdrawList',
      { address },
      { session: session.id }
    ),
    queryFn: async () => {
      const current = await wallet.getGasAccountSig();
      if (
        !current.sig ||
        current.accountId?.toLowerCase() !== address.toLowerCase()
      )
        throw new Error('GasAccount changed');
      return wallet.openapi.getWithdrawList({ id: address, sig: current.sig });
    },
    gcTime: 0,
  });
  const destinations =
    limits.data
      ?.flatMap((item) => {
        const account = accounts.find(
          (a) => a.address.toLowerCase() === item.recharge_addr.toLowerCase()
        );
        return account && item.total_withdraw_limit > 0
          ? [{ ...item, account }]
          : [];
      })
      .sort((a, b) => b.total_withdraw_limit - a.total_withdraw_limit) || [];
  const destination = recipient
    ? destinations.find((item) => item.account.address === recipient)
    : destinations[0];
  const networks =
    destination?.recharge_chain_list
      .flatMap((item) => {
        const info = findChainByServerID(item.chain_id);
        return info ? [{ item, info }] : [];
      })
      .sort((a, b) => b.item.withdraw_limit - a.item.withdraw_limit) || [];
  const defaultNetwork = networks.find(({ item }) => item.withdraw_limit > 0);
  const selected = network
    ? networks.find(({ item }) => item.chain_id === network)
    : defaultNetwork;
  const chain = selected?.item;
  const result =
    chain && balance != null ? withdrawal(balance, chain) : undefined;

  const submit = async () => {
    if (busy || balance == null || !result?.valid || !chain || !destination)
      return;
    setBusy(true);
    try {
      await submitWithdrawal({
        wallet,
        address,
        sig,
        balance,
        recipient: destination.recharge_addr,
        chain,
        canContinue,
      });
      onSuccess();
    } catch {
      message.error(asking('gasWithdrawFailed', t('global.failed')));
    } finally {
      setBusy(false);
    }
  };
  if (session.sig !== sig)
    return (
      <div>
        {t('global.failed')}
        <AskHint question="gasAccountFailed" />
      </div>
    );
  const pending = limits.isPending;
  if (limits.isError)
    return (
      <div className="flex items-center justify-center">
        <button type="button" onClick={() => limits.refetch()}>
          {t('global.tryAgain')}
        </button>
        <AskHint question="gasAccountFailed" />
      </div>
    );
  if (!pending && !destinations.length)
    return (
      <div>
        {t('page.gasAccount.withdrawPopup.noEligibleAddr')}
        <AskHint question="gasWithdrawLimit" />
      </div>
    );
  return (
    <>
      <PickerField
        label={t('page.gasAccount.withdrawPopup.recipientAddress')}
        canChoose={!pending && (destinations.length > 1 || !destination)}
        open={picker === 'address'}
        busy={busy}
        title={destination?.recharge_addr}
        onOpen={() => setPicker('address')}
      >
        {pending ? (
          <PickerPlaceholder />
        ) : destination ? (
          <AccountLabel
            account={destination.account}
            iconClassName="h-28 w-28"
            className="gap-10 font-medium"
          />
        ) : (
          t('page.gasAccount.withdrawPopup.selectRecipientAddress')
        )}
      </PickerField>
      {picker === 'address' && (
        <AddressPicker
          title={t('page.gasAccount.withdrawPopup.selectRecipientAddress')}
          options={destinations.map((item) => ({
            account: item.account,
            detail: usd(item.total_withdraw_limit),
          }))}
          value={destination?.account}
          onClose={() => setPicker(undefined)}
          onSelect={(next) => {
            if (next.address === destination?.account.address) return;
            setRecipient(next.address);
            setNetwork('');
          }}
        />
      )}
      <div className="flex flex-col gap-10">
        <PickerField
          label={t('page.terminal.gas.receiveNetwork')}
          hint={{
            hint: t('page.gasAccount.withdrawPopup.riskMessageFromChain'),
            question: 'gasWithdrawLimit',
          }}
          canChoose={!!defaultNetwork && (networks.length > 1 || !selected)}
          open={picker === 'network'}
          busy={busy}
          onOpen={() => setPicker('network')}
        >
          {pending ? (
            <PickerPlaceholder network />
          ) : selected ? (
            <NetworkLabel network={selected} />
          ) : (
            <span className="text-term-text-body">
              {t(
                defaultNetwork
                  ? 'page.terminal.network.title'
                  : 'page.gasAccount.withdrawPopup.noEligibleChain'
              )}
            </span>
          )}
        </PickerField>
        {result && chain && !result.valid && (
          <p role="alert" className="text-term-caption-1 text-term-red-default">
            {t(
              result.amount > chain.l1_balance
                ? 'page.gasAccount.withdrawPopup.noEnoughValueBalance'
                : 'page.gasAccount.withdrawPopup.noEnoughGas'
            )}
            <AskHint
              question={
                result.amount > chain.l1_balance ? 'gasVaultShort' : 'gasTooLow'
              }
            />
          </p>
        )}
        {(pending || balance == null || result?.valid) && (
          <p
            aria-busy={pending || balance == null}
            className="flex min-h-16 items-center text-term-caption-1 text-term-text-foot tabular-nums"
          >
            {result && chain ? (
              t('page.terminal.gas.arrivalAfterFee', {
                fee: usd(chain.withdraw_fee),
                amount: usd(result.net.toNumber()),
              })
            ) : (
              <ValuePlaceholder />
            )}
          </p>
        )}
      </div>
      {picker === 'network' && (
        <WithdrawNetworkPicker
          networks={networks}
          value={chain?.chain_id}
          onSelect={setNetwork}
          onClose={() => setPicker(undefined)}
        />
      )}
      {(pending || (chain && destination)) && (
        <button
          type="button"
          disabled={!result?.valid || busy}
          onClick={submit}
          className="min-h-[44px] w-full rounded-term-element bg-term-brand-default font-medium hover:opacity-90 disabled:bg-term-brand-disable disabled:text-term-text-foot"
        >
          {busy
            ? t('global.Loading')
            : t('page.terminal.gas.withdraw') +
              (result ? ' ' + usd(result.amount) : '')}
        </button>
      )}
    </>
  );
}

type WithdrawNetwork = { info: Chain; item: RechargeChainItem };

function NetworkLabel({
  network: { info, item },
}: {
  network: WithdrawNetwork;
}) {
  const { t } = useTranslation();
  return (
    <>
      <span className="flex min-w-0 items-center gap-10 font-medium">
        <img
          src={info.logo}
          className="h-28 w-28 shrink-0 rounded-full"
          alt=""
        />
        <span className="truncate">{info.name}</span>
      </span>
      <span className="ml-auto shrink-0 text-right tabular-nums">
        {usd(item.withdraw_limit)}
        <span className="block text-term-caption-1 text-term-text-body">
          {t('page.gasAccount.withdrawPopup.withdrawalLimit')}
        </span>
      </span>
    </>
  );
}

function WithdrawNetworkPicker({
  networks,
  value,
  onSelect,
  onClose,
}: {
  networks: WithdrawNetwork[];
  value?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const keyword = search.trim().toLowerCase();
  const rows = networks.filter(
    ({ info }) =>
      !keyword ||
      info.name.toLowerCase().includes(keyword) ||
      info.nativeTokenSymbol?.toLowerCase().includes(keyword) ||
      String(info.id).startsWith(keyword)
  );
  return (
    <SelectorDialog<string>
      title={t('page.terminal.network.title')}
      placeholder={t('page.terminal.network.search')}
      search={search}
      onSearch={setSearch}
      onSelect={onSelect}
      onClose={onClose}
    >
      {(choose) =>
        rows.length ? (
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {rows.map((row) => (
              <SelectorOption
                key={row.item.chain_id}
                selected={row.item.chain_id === value}
                disabled={!(row.item.withdraw_limit > 0)}
                onClick={() => choose(row.item.chain_id)}
              >
                <NetworkLabel network={row} />
              </SelectorOption>
            ))}
          </ul>
        ) : (
          <SelectorStatus>
            {t('page.terminal.network.noResults')}
          </SelectorStatus>
        )
      }
    </SelectorDialog>
  );
}
