import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import BigNumber from 'bignumber.js';
import { useQuery } from '@tanstack/react-query';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { isFullVersionAccountType } from '@/utils/account';
import { tokenQueryOptions } from '@/ui/query/resources/token';
import { useDebouncedValue } from '@/ui/hooks/useDebounceValue';
import { wallet } from '@/ui/wallet';
import { AMOUNT_INPUT_NUMBER_RE, formatUsdValue } from '@/ui/utils/number';
import { findChainByServerID } from '@/utils/chain';
import { hasGasAccountBridgeSupportTokens } from '@/ui/views/GasAccount/utils/bridgeSupportTokens';
import {
  buildSupportedTokenSet,
  useGasAccountDepositAvailableTokens,
  getTokenUsdValue,
  invalidateGasAccountDepositTokensCache,
} from '@/ui/views/GasAccount/hooks/useDepositTokenAvailability';
import {
  buildOwnerAccountMap,
  getDepositAmountValidation,
  getMinDepositUsdValue,
} from '@/ui/views/GasAccount/components/GasAccountDepositTokenForm.utils';
import {
  fetchGasAccountBridgeQuote,
  getGasAccountBridgeRawAmount,
} from '@/ui/views/GasAccount/components/depositUtils';
import { PickerField } from '../../../components/PickerField';
import {
  TokenPicker,
  TokenRow,
  tokenKey,
} from '../../../components/TokenPicker';
import { PickerPlaceholder } from './PickerPlaceholder';
import { ValuePlaceholder } from '../../../components/ValuePlaceholder';
import { AskHint } from '../../../feedback/AskHint';
import { submitDeposit, quoteKey } from './transactions';

export function Deposit({
  gasAccountId,
  busy,
  setBusy,
  onSuccess,
  canContinue,
}: {
  gasAccountId?: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSuccess: () => void;
  canContinue: () => boolean;
}) {
  const { t } = useTranslation();
  const { allSortedAccountList } = useAccounts();
  const [picker, setPicker] = useState(false);
  const [choice, choose] = useState<string>();
  const [input, setInput] = useState('');
  const {
    availableTokens,
    tokenSnapshot,
    isCheckingAvailability,
    refreshAvailableTokens,
  } = useGasAccountDepositAvailableTokens({ includeTokenSnapshot: true });
  useLayoutEffect(() => {
    void refreshAvailableTokens();
  }, [refreshAvailableTokens]);

  // Use the same keyring priority as the popup if an address was imported twice.
  const owners = useMemo(
    () =>
      buildOwnerAccountMap(
        availableTokens,
        allSortedAccountList.filter(isFullVersionAccountType)
      ),
    [availableTokens, allSortedAccountList]
  );
  const available = useMemo(
    () =>
      availableTokens.filter(
        (item) =>
          owners.has(item.owner_addr.toLowerCase()) &&
          findChainByServerID(item.chain)
      ),
    [availableTokens, owners]
  );
  const unavailable =
    tokenSnapshot === null ||
    (!!tokenSnapshot &&
      !hasGasAccountBridgeSupportTokens(tokenSnapshot.bridgeSupportTokens));
  const options = useMemo(() => {
    if (!picker || !tokenSnapshot || unavailable) return [];
    const { ownedTokens, bridgeSupportTokens } = tokenSnapshot;
    const enabled = new Set(available.map(tokenKey));
    const wallets = new Map(
      allSortedAccountList
        .filter(isFullVersionAccountType)
        .map((a) => [a.address.toLowerCase(), a])
    );
    const supported = buildSupportedTokenSet([
      ...bridgeSupportTokens.wallet_tokens,
      ...bridgeSupportTokens.hyperliquid_tokens,
    ]);
    const other = ownedTokens
      .filter(
        (item) =>
          item.amount > 0 &&
          wallets.has(item.owner_addr.toLowerCase()) &&
          !enabled.has(tokenKey(item)) &&
          findChainByServerID(item.chain)
      )
      .sort((a, b) => getTokenUsdValue(b) - getTokenUsdValue(a));
    return [...available, ...other].map((item) => {
      const usdValue = getTokenUsdValue(item);
      const owner = item.owner_addr.toLowerCase();
      return {
        token: item,
        owner: owners.get(owner) ?? wallets.get(owner),
        usdValue: usdValue > 0 ? usdValue : undefined,
        disabledReason: enabled.has(tokenKey(item))
          ? undefined
          : !supported.has(item.chain + ':' + item.id.toLowerCase())
          ? t('page.terminal.gas.unsupported')
          : usdValue > 0
          ? t('page.gasAccount.depositPopup.insufficientBalanceLabel')
          : '—',
      };
    });
  }, [
    picker,
    tokenSnapshot,
    unavailable,
    available,
    allSortedAccountList,
    owners,
    t,
  ]);

  // Available tokens are ranked by USD value. Follow updates until the user
  // picks a token or enters an amount, then keep the payer fixed.
  const selected = choice
    ? available.find((item) => tokenKey(item) === choice)
    : available[0];
  useEffect(() => {
    if (input && selected && !choice) choose(tokenKey(selected));
  }, [input, selected, choice]);
  const account = selected && owners.get(selected.owner_addr.toLowerCase());
  const details = useQuery(
    tokenQueryOptions({
      address: account?.address,
      chainServerId: selected?.chain,
      tokenId: selected?.id,
    })
  );
  // getToken is scoped by the payer in the query key. Its response has no owner.
  const currentDetails =
    !!selected &&
    details.data?.chain === selected.chain &&
    details.data?.id?.toLowerCase() === selected.id.toLowerCase();
  const detailsFailed =
    details.isError || (!!selected && details.isSuccess && !currentDetails);
  const token =
    selected && currentDetails
      ? {
          ...selected,
          ...details.data,
          owner_addr: selected.owner_addr,
          gasAccountDepositType: selected.gasAccountDepositType,
        }
      : selected;
  const amount = Number(input);
  const bridge = token?.gasAccountDepositType === 'bridge';
  const minDepositUsd = getMinDepositUsdValue();
  const validation = getDepositAmountValidation({
    hasSelectedToken: !!token,
    hasSelectedOwnerAccount: !!account,
    usdValue: input,
    amountValue: amount,
    isBridgeDeposit: bridge,
    directTokenBalance: Number(token?.amount || 0),
    tokenBalanceUsd: getTokenUsdValue(token),
    hasTokenPrice: !!token?.price,
    minDepositUsd,
    messages: {
      unavailablePaymentWallet: t(
        'page.gasAccount.depositPopup.unavailablePaymentWallet'
      ),
      invalidAmount: t('page.gasAccount.depositPopup.invalidAmount'),
      zeroInvalidAmount: t('page.gasAccount.depositPopup.zeroInvalidAmount'),
      minAmountRequired: t('page.gasAccount.depositPopup.minAmountRequired', {
        value: minDepositUsd,
      }),
      insufficientTokenBalance: t('page.gasTopUp.InsufficientBalanceTips'),
      fetchQuoteFailed: t('page.perps.depositAmountPopup.fetchQuoteFailed'),
      insufficientBalanceLabel: t(
        'page.gasAccount.depositPopup.insufficientBalanceLabel'
      ),
    },
  });
  const rawAmount =
    token && validation.isValid
      ? bridge
        ? getGasAccountBridgeRawAmount({ token, usdValue: amount })
        : new BigNumber(input)
            .shiftedBy(token.decimals)
            .integerValue(BigNumber.ROUND_DOWN)
            .toFixed()
      : '';
  const debounced = useDebouncedValue(rawAmount, 300);
  const quote = useQuery({
    queryKey: quoteKey(account, token, rawAmount, amount),
    queryFn: () => {
      if (!token || !account || !rawAmount)
        throw new Error('Missing payment details');
      return fetchGasAccountBridgeQuote({
        wallet,
        token,
        account,
        usdValue: amount,
        fromTokenRawAmount: rawAmount,
      });
    },
    enabled:
      bridge && !!account && !!rawAmount && debounced === rawAmount && !busy,
    gcTime: 0,
  });
  // isFetching alone misses the debounce interval after an amount change.
  const waitingForQuote =
    bridge &&
    validation.isValid &&
    (debounced !== rawAmount || quote.isPending || quote.isFetching);
  const estimatedUsd = bridge ? quote.data?.to_token_amount : amount;
  const canSubmit =
    !!token &&
    !!account &&
    currentDetails &&
    validation.isValid &&
    !unavailable &&
    !busy &&
    !details.isFetching &&
    !details.isError &&
    (!bridge || (!waitingForQuote && !!quote.data?.tx && !quote.isError));
  const submit = async () => {
    if (!canSubmit || !token || !account) return;
    setBusy(true);
    try {
      await submitDeposit({
        wallet,
        gasAccountId,
        account,
        token,
        amount,
        rawAmount,
        quote: quote.data,
        canContinue,
      });
      invalidateGasAccountDepositTokensCache(account.address);
      choose(undefined);
      setInput('');
      message.success(t('page.gasAccount.depositSubmitted'));
      onSuccess();
      void refreshAvailableTokens();
      void details.refetch();
    } catch {
      message.error(t('page.gasAccount.depositPopup.depositFailed'));
    } finally {
      setBusy(false);
    }
  };
  const error =
    validation.errorMessage ||
    (quote.isError && bridge
      ? t('page.perps.depositAmountPopup.fetchQuoteFailed')
      : '');
  const canRetry = unavailable || detailsFailed || quote.isError;
  const showEstimate =
    validation.isValid && !canRetry && !waitingForQuote && estimatedUsd != null;
  return (
    <>
      <DepositForm
        busy={busy}
        picker={picker}
        onPick={() => setPicker(true)}
        input={input}
        setInput={setInput}
        onSubmit={canSubmit ? submit : undefined}
        payment={
          token ? (
            <TokenRow token={token} usdValue={getTokenUsdValue(token)} />
          ) : isCheckingAvailability ? (
            <PickerPlaceholder />
          ) : unavailable ? (
            t('global.failed')
          ) : choice ? (
            t('page.gasAccount.depositPopup.unavailablePaymentWallet')
          ) : (
            t('page.gasAccount.depositPopup.noAvailableToken')
          )
        }
      >
        {error ? (
          <p role="alert" className="text-term-red-default">
            {error}
            {/* An amount out of range says all there is to say. */}
            {!validation.errorMessage && <AskHint question="gasQuoteFailed" />}
          </p>
        ) : (
          <p
            role="status"
            aria-busy={waitingForQuote}
            className="flex items-center text-term-text-foot tabular-nums"
          >
            {showEstimate &&
              t('page.gasAccount.depositPopup.estReceiveLabel', {
                usd: formatUsdValue(estimatedUsd),
              })}
            {waitingForQuote && !canRetry && <ValuePlaceholder />}
          </p>
        )}
        {canRetry && (
          <button
            type="button"
            className="shrink-0 text-term-brand-default"
            onClick={() => {
              void refreshAvailableTokens(true);
              if (token) void details.refetch();
              if (bridge && rawAmount) void quote.refetch();
            }}
          >
            {t('global.tryAgain')}
          </button>
        )}
      </DepositForm>
      {picker && (
        <TokenPicker
          title={t('page.terminal.gas.select')}
          placeholder={t('page.dashboard.assets.searchTokenPlaceholder')}
          loading={isCheckingAvailability}
          onRetry={
            unavailable ? () => void refreshAvailableTokens(true) : undefined
          }
          options={options}
          value={token && tokenKey(token)}
          onClose={() => setPicker(false)}
          onSelect={(item) => choose(tokenKey(item))}
        />
      )}
    </>
  );
}

export function DepositForm({
  busy = false,
  picker = false,
  onPick,
  input = '',
  setInput,
  onSubmit,
  payment = <PickerPlaceholder />,
  children,
}: {
  busy?: boolean;
  picker?: boolean;
  onPick?: () => void;
  input?: string;
  setInput?: (value: string) => void;
  onSubmit?: () => void;
  payment?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <PickerField
        label={t('page.terminal.gas.paying')}
        canChoose
        open={picker}
        busy={busy || !onPick}
        onOpen={() => onPick?.()}
      >
        {payment}
      </PickerField>
      <div>
        <label className="block text-term-caption-1 text-term-text-body">
          {t('page.terminal.gas.amount')}
          <span className="mt-8 flex h-[44px] items-center gap-4 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 text-term-title-20 focus-within:border-term-brand-default">
            $
            <input
              inputMode="decimal"
              placeholder="0"
              className="min-w-0 flex-1 bg-transparent font-medium text-term-title-1 outline-none placeholder:text-term-text-foot"
              disabled={busy || !setInput}
              value={input}
              onChange={(e) => {
                if (AMOUNT_INPUT_NUMBER_RE.test(e.target.value))
                  setInput?.(e.target.value);
              }}
            />
          </span>
        </label>
        <div className="mt-8 flex flex-wrap gap-8">
          {[1, 5, 10, 20, 50, 100].map((value) => (
            <button
              key={value}
              type="button"
              disabled={busy || !setInput}
              aria-pressed={Number(input) === value}
              onClick={() => setInput?.(String(value))}
              className="h-28 rounded-term-element border border-solid border-term-line-card-sm px-12 text-term-caption-1 font-medium hover:bg-term-card-bg-small aria-pressed:bg-term-brand-2"
            >
              ${value}
            </button>
          ))}
        </div>
        <div className="mt-8 flex min-h-16 items-center gap-8 text-term-caption-1">
          {children}
        </div>
      </div>
      <button
        type="button"
        className="min-h-[44px] w-full rounded-term-element bg-term-brand-default font-medium hover:opacity-90 disabled:bg-term-brand-disable disabled:text-term-text-foot"
        disabled={!onSubmit || busy}
        onClick={onSubmit}
      >
        {busy ? t('global.Loading') : t('page.terminal.gas.topUp')}
      </button>
    </>
  );
}
