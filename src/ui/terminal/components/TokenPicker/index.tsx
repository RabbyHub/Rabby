import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import TokenWithChain from '@/ui/component/TokenWithChain';
import type { Account } from '@/background/service/preference';
import { AccountLabel } from '../AccountLabel';
import { getTokenSymbol } from '@/ui/utils/token';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import {
  SelectorDialog,
  SelectorLoading,
  SelectorOption,
  SelectorStatus,
} from '../SelectorDialog';

type PickerToken = TokenItem & { owner_addr?: string };

export const tokenKey = ({ owner_addr, chain, id }: PickerToken) =>
  (owner_addr ? owner_addr.toLowerCase() + ':' : '') +
  chain +
  ':' +
  id.toLowerCase();

export type TokenOption = {
  token: PickerToken;
  owner?: Account;
  usdValue?: number;
  disabledReason?: string;
};

export function TokenRow({
  token,
  owner,
  usdValue,
  disabledReason,
}: TokenOption) {
  const symbol = getTokenSymbol(token);
  return (
    <>
      <TokenWithChain
        token={token}
        width="32px"
        height="32px"
        className="shrink-0"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-2 text-left">
        <span className="truncate font-medium">{symbol}</span>
        {owner && (
          <AccountLabel
            account={owner}
            iconClassName="h-14 w-14"
            className="gap-4 text-term-caption-1 text-term-text-body"
          />
        )}
      </span>
      <span className="flex min-w-0 max-w-[55%] flex-col gap-2 text-right tabular-nums">
        <span className="truncate">
          {usdValue == null ? '—' : formatUsdValue(usdValue)}
        </span>
        <span className="break-words text-term-caption-1 text-term-text-body">
          {disabledReason || formatTokenAmount(token.amount) + ' ' + symbol}
        </span>
      </span>
    </>
  );
}

/** The caller owns token eligibility, order and pricing. */
export function TokenPicker({
  title,
  placeholder,
  options,
  value,
  loading,
  onRetry,
  onSelect,
  onClose,
}: {
  title: string;
  placeholder: string;
  options: TokenOption[];
  value?: string;
  loading?: boolean;
  onRetry?: () => void;
  onSelect: (token: PickerToken) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const rows = needle
    ? options.filter(({ token }) =>
        [getTokenSymbol(token), token.name].some((s) =>
          s?.toLowerCase().includes(needle)
        )
      )
    : options;

  return (
    <SelectorDialog<PickerToken>
      title={title}
      placeholder={placeholder}
      search={search}
      onSearch={setSearch}
      onSelect={onSelect}
      onClose={onClose}
    >
      {(choose) =>
        loading ? (
          <SelectorLoading />
        ) : onRetry || !rows.length ? (
          <SelectorStatus>
            {onRetry ? (
              <button
                type="button"
                className="rounded-term-element bg-term-brand-1 px-16 py-8 text-term-brand-default hover:bg-term-brand-2"
                onClick={onRetry}
              >
                {t('global.tryAgain')}
              </button>
            ) : needle && options.length ? (
              t('component.TokenSelector.noMatch')
            ) : (
              t('component.TokenSelector.noTokens')
            )}
          </SelectorStatus>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {rows.map((option) => {
              const key = tokenKey(option.token);
              const selected = value === key;
              return (
                <SelectorOption
                  key={key}
                  selected={selected}
                  disabled={!!option.disabledReason}
                  onClick={() => choose(option.token)}
                >
                  <TokenRow {...option} />
                </SelectorOption>
              );
            })}
          </ul>
        )
      }
    </SelectorDialog>
  );
}
