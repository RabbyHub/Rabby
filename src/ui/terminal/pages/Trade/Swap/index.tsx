import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from '@/background/service/preference';
import { SWAP_SUPPORT_CHAINS } from '@/constant';
import type { Chain } from '@/types/chain';
import { findChain, waitForLocalMainnetList } from '@/utils/chain';
import { RcIconChevronRightCC, RcIconSwapCC } from '@/ui/assets/terminal';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { accountActions } from '@/ui/state/account';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { NetworkDialog } from '@/ui/terminal/components/NetworkDialog';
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

export default function Swap() {
  const { t } = useTranslation();
  const initialized = useWalletStatusStore((s) => s.isInitialized);
  const unlocked = useWalletStatusStore((s) => s.isBooted && s.isUnlocked);
  if (!initialized) return <Skeleton />;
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
  if (ready === undefined) return <Skeleton />;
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
const card =
  'min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-16';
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
  const [modal, setModal] = useState<'chain' | 'pay' | 'receive'>();
  const [panels, setPanels] = useState<Panel[]>([]);
  const panel = panels[panels.length - 1];
  const back = () => setPanels((list) => list.slice(0, -1));
  const open = (next: Panel) =>
    setPanels((list) => [...list.filter((p) => p !== next), next]);
  const compare = !!(form.amount && form.receive && !panel);
  const showSources = !compare && (!panel || panel === 'sources');
  const title = compare
    ? 'page.terminal.trade.compare'
    : showSources
    ? 'page.terminal.trade.sources'
    : panel === 'history'
    ? 'page.swap.swap-history'
    : 'page.swap.slippage-tolerance';
  return (
    <div className="grid min-h-[632px] grid-cols-2 gap-20 font-term text-term-body-14 text-term-title-1">
      <fieldset disabled={execution.submitting} className={card}>
        <div className="mb-12 flex items-center gap-6">
          <button
            className="mr-auto flex h-[36px] w-[180px] items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-10"
            onClick={() => setModal('chain')}
          >
            <img className="h-20 w-20 rounded-[6px]" src={chain.logo} alt="" />
            {chain.name}
            <RcIconChevronRightCC className="ml-auto h-16 w-16 rotate-90 text-term-text-foot" />
          </button>
          {[1, 56, 8453, 4663, 42161].map((id) => {
            const item = findChain({ id });
            return item && SWAP_SUPPORT_CHAINS.includes(item.enum) ? (
              <button
                key={id}
                title={item.name}
                aria-pressed={item.id === chain.id}
                className="grid h-32 w-32 place-items-center rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small aria-pressed:bg-term-brand-2"
                onClick={() => onChain(item)}
              >
                <img
                  className="h-18 w-18 rounded-[5px]"
                  src={item.logo}
                  alt={item.name}
                />
              </button>
            ) : null;
          })}
        </div>
        {form.loading ? (
          <Skeleton />
        ) : (
          <>
            <AmountCard
              side="pay"
              form={form}
              quotes={quotes}
              open={() => setModal('pay')}
            />
            <div className="relative flex h-12 items-center justify-center">
              <button
                className="absolute z-10 grid h-36 w-36 place-items-center rounded-full border border-solid border-term-brand-4 bg-term-bg-1 text-term-brand-default disabled:opacity-40"
                aria-label={t('page.terminal.trade.reverse')}
                onClick={form.reverse}
                disabled={!form.receive}
              >
                <RcIconSwapCC className="h-20 w-20 rotate-90" />
              </button>
            </div>
            <AmountCard
              side="receive"
              form={form}
              quotes={quotes}
              open={() => setModal('receive')}
            />
            {form.failed && (
              <button onClick={form.retry}>{t('global.tryAgain')}</button>
            )}
            <Slippage
              form={form}
              quotes={quotes}
              details={() => open('slippage')}
            />
            <SwapAction
              form={form}
              quotes={quotes}
              execution={execution}
              onSubmit={() => open('history')}
            />
          </>
        )}
      </fieldset>
      <section className={card}>
        <header className="flex items-center gap-12">
          {panel && (
            <button className="text-term-brand-default" onClick={back}>
              ← {t('global.back')}
            </button>
          )}
          <h2 className="text-term-body-16 font-bold text-term-text-body">
            {t(title)}
          </h2>
          {panel !== 'history' && (
            <button
              className="ml-auto text-term-brand-default"
              onClick={() => open('history')}
            >
              {t('page.swap.swap-history')}
            </button>
          )}
        </header>
        {showSources && <QuoteSources sources={sources} />}
        {compare && (
          <QuoteList
            form={form}
            quotes={quotes}
            choose={() => open('sources')}
            allOff={!sources.enabled.length}
          />
        )}
        {panel === 'history' && (
          <History
            address={account.address}
            chain={chain}
            progress={execution.progress}
            refreshBalance={form.retry}
          />
        )}
        {panel === 'slippage' && (
          <SlippageDetails
            quotes={quotes}
            apply={() => {
              form.setSlippage(undefined);
              back();
            }}
          />
        )}
      </section>
      {modal === 'chain' ? (
        <NetworkDialog
          address={account.address}
          value={chain.enum}
          allowedChains={SWAP_SUPPORT_CHAINS}
          onSelect={onChain}
          onClose={() => setModal(undefined)}
        />
      ) : (
        modal && (
          <TokenSelector
            form={form}
            side={modal}
            close={() => setModal(undefined)}
          />
        )
      )}
    </div>
  );
}
