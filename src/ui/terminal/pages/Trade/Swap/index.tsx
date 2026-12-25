import React, { useEffect, useState } from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import type { Account } from '@/background/service/preference';
import { DEX_WITH_WRAP, SWAP_SUPPORT_CHAINS } from '@/constant';
import type { Chain } from '@/types/chain';
import { findChain, waitForLocalMainnetList } from '@/utils/chain';
import { ReactComponent as ReverseIcon } from 'ui/assets/terminal/reverse-swap-cc.svg';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { accountActions } from '@/ui/state/account';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { cn } from '@/ui/utils/cn';
import { getTokenSymbol } from '@/ui/utils/token';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { NetworkSwitcher } from '@/ui/terminal/components/NetworkDialog/NetworkSwitcher';
import { AmountCard } from './AmountCard';
import { TokenSelector } from './TokenSelector';
import { Slippage, SlippageDetails } from './Slippage';
import { QuoteList } from './QuoteList';
import { QuoteSources } from './QuoteSources';
import { SwapAction } from './SwapAction';
import { History } from './History';
import { Skeleton } from './Skeleton';
import { useSwapForm } from './useSwapForm';
import { useSwapSources } from './useSwapSources';
import { useSwapQuotes } from './useSwapQuotes';
import { useSwapExecution } from './useSwapExecution';
import { balanceOf } from './quotes';
import type { SubmittedSwap } from './History';

const card =
  'min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-16';
const link = 'text-term-brand-default hover:underline';
const shortcuts = [1, 56, 8453, 4663, 42161];

export default function Swap() {
  const { t } = useTranslation();
  const initialized = useWalletStatusStore((s) => s.isInitialized);
  const unlocked = useWalletStatusStore((s) => s.isBooted && s.isUnlocked);
  if (!initialized) return <Skeleton className="h-[632px] w-full" />;
  return unlocked ? (
    <AccountPage />
  ) : (
    <div className="text-term-text-body">{t('page.terminal.trade.locked')}</div>
  );
}

function AccountPage() {
  const { t } = useTranslation();
  const account = useCurrentAccount();
  useSyncCurrentAccount();
  const [ready, setReady] = useState<boolean>();
  useEffect(() => {
    let live = true;
    Promise.all([
      waitForLocalMainnetList(),
      accountActions.getCurrentAccountAsync(),
    ]).then(
      () => {
        if (live) setReady(true);
      },
      () => {
        if (live) setReady(false);
      }
    );
    return () => {
      live = false;
    };
  }, []);
  if (ready === undefined) return <Skeleton className="h-[632px] w-full" />;
  const eth = findChain({ id: 1 });
  if (!ready || !eth || !account)
    return (
      <div role="alert" className="text-term-text-body">
        {t(!account ? 'page.terminal.addressSwitcher.label' : 'global.failed')}
      </div>
    );
  return (
    <NetworkPage
      key={`${account.type}:${account.brandName}:${account.address}`}
      account={account}
      initial={eth}
    />
  );
}

function NetworkPage({
  account,
  initial,
}: {
  account: Account;
  initial: Chain;
}) {
  const [chain, setChain] = useState(initial);
  return (
    <SwapPage
      key={chain.id}
      account={account}
      chain={chain}
      onChain={setChain}
    />
  );
}

type Panel = 'sources' | 'history' | 'slippage';

function SwapPage({
  account,
  chain,
  onChain,
}: {
  account: Account;
  chain: Chain;
  onChain: (chain: Chain) => void;
}) {
  const { t } = useTranslation();
  const form = useSwapForm(account.address, chain);
  const sources = useSwapSources(chain.enum);
  const quotes = useSwapQuotes(form, sources.enabled);
  const execution = useSwapExecution(account, form, quotes);
  const [panel, setPanel] = useState<Panel>();
  const [modal, setModal] = useState<'pay' | 'receive'>();
  const [submitted, setSubmitted] = useState<SubmittedSwap>();
  const busy = execution.submitting;
  const hasPair = !!(form.amount && form.pay && form.receive);
  const showRoutes =
    hasPair && !panel && (quotes.wrap || sources.enabled.length > 0);
  const custom = form.slippage;
  const auto = custom === undefined;
  const tolerance = Number(quotes.tolerance);
  const warning =
    tolerance > 0 && tolerance < 0.1
      ? 'low'
      : tolerance > 10
      ? 'high'
      : undefined;
  const compareUsd =
    form.amount && form.pay
      ? new BigNumber(form.amount).times(form.pay.price || 0)
      : undefined;
  return (
    <div className="grid min-h-[632px] grid-cols-2 gap-20 font-term text-term-body-14 text-term-text-body max-[900px]:grid-cols-1">
      <div
        className={cn(card, 'flex flex-col pb-40 min-[901px]:min-h-[630px]')}
      >
        <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
          <div className="mb-12 flex flex-wrap items-center justify-between gap-8">
            <NetworkSwitcher
              chainEnum={chain.enum}
              allowedChains={SWAP_SUPPORT_CHAINS}
              className="w-[180px] gap-8 border-term-line-card-sm bg-term-card-bg-input pl-12 pr-6 [&>img]:size-20 [&>img:last-child]:ml-auto [&>span]:text-term-body-16 [&>span]:font-medium"
              address={account.address}
              onSelect={onChain}
            />
            <div className="flex gap-[5px]">
              {shortcuts.map((id) => {
                const option = findChain({ id });
                return option && SWAP_SUPPORT_CHAINS.includes(option.enum) ? (
                  <button
                    type="button"
                    key={id}
                    title={option.name}
                    aria-pressed={option.id === chain.id}
                    onClick={() => onChain(option)}
                    className="grid size-32 place-items-center rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small hover:border-term-brand-4 aria-pressed:bg-term-brand-1"
                  >
                    <img
                      alt={option.name}
                      src={option.logo}
                      className="size-18 rounded-[4px]"
                    />
                  </button>
                ) : null;
              })}
            </div>
          </div>
          <AmountCard
            token={form.pay}
            value={form.display}
            balance={form.pay ? balanceOf(form.pay) : undefined}
            percent={+form.percent.toFixed(1)}
            canMax={form.canMax}
            onChange={(value) => {
              form.setAmount(value);
              setPanel(undefined);
            }}
            onPercent={(value) => {
              form.setPercent(value);
              setPanel(undefined);
            }}
            onPick={() => setModal('pay')}
          />
          <div className="relative flex h-12 items-center justify-center">
            <button
              type="button"
              disabled={!form.receive}
              aria-label={t('page.terminal.trade.reverse')}
              className="relative grid size-[36px] place-items-center rounded-full border border-solid border-term-brand-disable bg-term-text-info text-term-brand-default before:absolute before:inset-0 before:rounded-full before:bg-term-brand-2 enabled:hover:border-term-brand-default disabled:opacity-50"
              onClick={() => {
                form.reverse();
                setPanel(undefined);
              }}
            >
              <ReverseIcon className="relative size-18" />
            </button>
          </div>
          <AmountCard
            token={form.receive}
            value={quotes.output}
            loading={quotes.loading && !quotes.output}
            balance={form.receive ? balanceOf(form.receive) : undefined}
            compareUsd={compareUsd}
            onPick={() => setModal('receive')}
          />
          {form.failed && (
            <button type="button" className={link} onClick={form.retry}>
              {t('global.tryAgain')}
            </button>
          )}
          {quotes.wrap ? (
            <div className="mt-28">{t('page.swap.no-fees-for-wrap')}</div>
          ) : (
            <Slippage
              value={quotes.tolerance}
              auto={auto}
              hasAmount={!!form.amount}
              error={quotes.slippageError}
              warning={warning}
              suggested={quotes.recommended}
              fee={quotes.feeRate}
              onDetails={() => setPanel('slippage')}
              onChange={(value) => {
                form.setSlippage(value || undefined);
                setPanel(undefined);
              }}
            />
          )}
        </fieldset>
        <SwapAction
          form={form}
          quotes={quotes}
          execution={execution}
          onSubmit={() => {
            const dexId = quotes.selected?.name as keyof typeof DEX_WITH_WRAP;
            setSubmitted({
              createAt: Date.now(),
              dex: DEX_WITH_WRAP[dexId]?.name || dexId,
              pay: {
                symbol: getTokenSymbol(form.pay),
                logo: form.pay?.logo_url,
                amount: form.display,
              },
              receive: {
                symbol: getTokenSymbol(form.receive),
                logo: form.receive?.logo_url,
                amount: quotes.output,
              },
            });
            setPanel('history');
          }}
        />
      </div>
      <fieldset
        disabled={busy && panel !== 'history'}
        className={cn(card, 'm-0')}
      >
        {panel === 'slippage' ? (
          <SlippageDetails
            pay={getTokenSymbol(form.pay)}
            receive={getTokenSymbol(form.receive)}
            value={quotes.slippageError ? undefined : quotes.tolerance}
            auto={auto}
            recommended={
              auto && !!quotes.recommended && quotes.valid && !quotes.checking
            }
            onBack={() => setPanel(undefined)}
          />
        ) : showRoutes ? (
          <QuoteList
            confirming={execution.phase === 'confirming'}
            form={form}
            quotes={quotes}
            choose={() => setPanel('sources')}
            sources={sources.enabled}
          />
        ) : (
          <header className="mb-24 flex flex-wrap items-center justify-between gap-8">
            <h2
              className={cn(
                'm-0 font-bold',
                panel === 'history'
                  ? 'text-term-title-22 text-term-title-1'
                  : 'text-term-body-16 text-term-text-body'
              )}
            >
              {t(
                panel === 'history'
                  ? 'page.swap.swap-history'
                  : 'page.terminal.trade.sources'
              )}
            </h2>
            <div className="flex gap-16">
              {panel !== 'history' && (
                <button
                  type="button"
                  className={link}
                  onClick={() => setPanel('history')}
                >
                  {t('page.terminal.assets.history')}
                </button>
              )}
              {panel === 'history' ? (
                <button
                  type="button"
                  className={link}
                  onClick={() => setPanel(undefined)}
                >
                  {t('global.back')}
                </button>
              ) : (
                hasPair &&
                sources.enabled.length > 0 && (
                  <button
                    type="button"
                    className={link}
                    onClick={() => setPanel(undefined)}
                  >
                    {t('page.swap.view-quotes')}
                  </button>
                )
              )}
            </div>
          </header>
        )}
        {panel === 'history' && (
          <History
            address={account.address}
            chain={chain}
            progress={execution.progress}
            submitted={submitted}
            refreshBalance={form.retry}
          />
        )}
        {!showRoutes &&
          panel !== 'history' &&
          panel !== 'slippage' &&
          (quotes.wrap ? (
            <p className="m-0">{t('page.swap.wrap-contract')}</p>
          ) : (
            <QuoteSources sources={sources} />
          ))}
      </fieldset>
      {modal && (
        <TokenSelector
          form={form}
          side={modal}
          onSelect={(id) => {
            form.select(modal, id);
            setPanel(undefined);
          }}
          close={() => setModal(undefined)}
        />
      )}
    </div>
  );
}
