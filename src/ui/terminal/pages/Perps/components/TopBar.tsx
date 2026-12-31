import { ReactComponent as ScrollArrow } from '@/ui/assets/arrow-right-cc.svg';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KEYRING_TYPE } from '@/constant';
import { ReactComponent as Logo } from '@/ui/assets/perps/IconPerpsTopBarLogo.svg';
import { ReactComponent as Star } from '@/ui/assets/perps/IconFavoriteStarCC.svg';
import { useAccountToDisplayStore } from '@/ui/state/accountToDisplay';
import { cn } from '@/ui/utils/cn';
import { isSameAccount } from '@/utils/account';
import { AddressMenu } from '../../../components/AddressPicker/AddressMenu';
import { walletBalance } from '../../../components/AddressPicker/AddressRow';
import { useTerminalPerpsStore as store } from '../store';
import { formatPerpsCoin, isSelfSignAccount } from '../utils';
import { useTerminalPerpsState } from '../hooks/useTerminalPerpsState';
import { usePerpsNav } from '../hooks/useTerminalPerpsModalNav';
import { DepositPendingBadge } from './modals/DepositWithdrawSheets';
import { pairName } from './common';
import styles from '../Perps.module.css';

const FAVORITES_SCROLL_STEP = 320;
const tool =
  'h-28 cursor-pointer rounded-[6px] border border-solid border-term-line-card-sm bg-term-card-bg-small font-medium text-term-text-body hover:border-term-brand-disable hover:text-term-title-1';

function getPriceChangePercent(markPx?: string, prevDayPx?: string) {
  const mark = Number(markPx || 0);
  const prev = Number(prevDayPx || 0);
  if (!mark || !prev) return 0;
  return ((mark - prev) / prev) * 100;
}

function AccountSwitcher() {
  const { t } = useTranslation();
  const accounts = useAccountToDisplayStore((s) => s.accountsList);
  const { currentAccount, switchAccount } = useTerminalPerpsState();

  const perpsAccounts = useMemo(
    () =>
      accounts.filter(
        (item) =>
          item.type !== KEYRING_TYPE.WatchAddressKeyring &&
          item.type !== KEYRING_TYPE.GnosisKeyring
      ),
    [accounts]
  );

  const active =
    (currentAccount &&
      perpsAccounts.find((a) => isSameAccount(a, currentAccount))) ??
    currentAccount;

  return (
    <AddressMenu
      size="small"
      account={active}
      onSelect={(picked) => {
        if (!active || !isSameAccount(active, picked)) {
          void switchAccount(picked).catch(() => undefined);
        }
      }}
      menu={{
        label: t('page.terminal.nav.perps'),
        balanceLabel: t('page.perpsPro.accountInfo.balance'),
        triggerFallback: t('component.DesktopAccountSelector.selectAddress'),
        onOpen: () => {
          void useAccountToDisplayStore
            .getState()
            .getAllAccountsToDisplay()
            .catch(() => undefined);
        },
        rows: perpsAccounts.map((acc) => ({
          account: acc,
          balance: isSelfSignAccount(acc.type)
            ? walletBalance(acc)
            : 'Read only',
        })),
      }}
    />
  );
}

function FavoritesStrip({ favorites }: { favorites: string[] }) {
  const { t } = useTranslation();
  const markets = store((s) => s.marketDataMap);
  const ref = useRef<HTMLDivElement>(null);
  const [arrows, setArrows] = useState([false, false]);

  // Desktop parity (D.2): filter out delisted/missing markets and sort alphabetically.
  const sortedCoins = useMemo(
    () =>
      favorites
        .filter((coin) => Boolean(markets[coin]))
        .sort((a, b) => formatPerpsCoin(a).localeCompare(formatPerpsCoin(b))),
    [favorites, markets]
  );
  const isEmpty = sortedCoins.length === 0;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || isEmpty) {
      setArrows([false, false]);
      return;
    }
    const measure = () =>
      setArrows([
        el.scrollLeft > 1,
        el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
      ]);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [isEmpty, sortedCoins.length]);

  const arrow = (right: boolean) => (
    <button
      type="button"
      aria-label={right ? 'Scroll right' : 'Scroll left'}
      className="cursor-pointer border-0 bg-transparent px-4 text-term-body-16 text-term-text-foot hover:text-term-title-1"
      onClick={() =>
        ref.current?.scrollBy({
          left: right ? FAVORITES_SCROLL_STEP : -FAVORITES_SCROLL_STEP,
          behavior: 'smooth',
        })
      }
    >
      <ScrollArrow
        viewBox="0 0 20 20"
        className={cn('block h-16 w-16', !right && 'rotate-180')}
      />
    </button>
  );

  if (isEmpty) {
    return (
      <span className="truncate text-term-caption-1 text-term-text-sec">
        {t('page.perpsPro.topBar.favoriteEmpty')}
      </span>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-8 overflow-hidden">
      <Star
        viewBox="0 0 18 18"
        className="h-16 w-16 shrink-0 text-term-orange-default"
      />
      {arrows[0] && arrow(false)}
      <div
        ref={ref}
        className={cn(styles.scroll, 'min-w-0 flex-1 overflow-x-auto')}
      >
        <div className="flex w-max gap-24 whitespace-nowrap tabular-nums">
          {sortedCoins.map((coin) => {
            const market = markets[coin];
            if (!market) return null;
            const pct = getPriceChangePercent(market.markPx, market.prevDayPx);
            return (
              <button
                type="button"
                key={coin}
                className="flex cursor-pointer items-center gap-6 border-0 bg-transparent p-0 text-term-caption-1 text-term-text-body hover:text-term-title-1"
                onClick={() => store.getState().selectCoin(coin)}
              >
                <span>{pairName(coin, market)}</span>
                <span
                  className={
                    pct > 0
                      ? 'text-term-green-default'
                      : pct < 0
                      ? 'text-term-red-default'
                      : 'text-term-text-sec'
                  }
                >
                  {pct > 0 ? '+' : ''}
                  {pct.toFixed(2)}%
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {arrows[1] && arrow(true)}
    </div>
  );
}

export function TopBar() {
  const { t } = useTranslation();
  const { openPerpsPopup } = usePerpsNav();
  const favorites = store((s) => s.favoritedCoins);
  const pending = store((s) => s.localLoadingHistory.length);

  return (
    <section
      aria-label="Perps toolbar"
      className="flex h-[38px] shrink-0 items-center gap-24 rounded-[6px] border border-solid border-term-line-card-lg bg-term-card-bg-large px-12"
    >
      <div className="flex min-w-0 flex-1 items-center gap-12 overflow-hidden">
        <Logo viewBox="0 0 24 24" className="shrink-0" />
        <span className="h-12 border-l border-solid border-term-line" />
        {favorites.length === 0 ? (
          <span className="truncate text-term-caption-1 text-term-text-sec">
            {t('page.perpsPro.topBar.favoriteEmpty')}
          </span>
        ) : (
          <FavoritesStrip favorites={favorites} />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-12">
        <AccountSwitcher />
        <button
          type="button"
          className={cn(tool, 'px-12')}
          onClick={() => openPerpsPopup('deposit')}
        >
          {t('page.perpsPro.accountActions.deposit')}
        </button>
        {pending > 0 && (
          <button
            type="button"
            onClick={() => openPerpsPopup('deposit')}
            className="flex h-28 cursor-pointer items-center gap-6 rounded-[6px] border-0 bg-term-orange-bg-1 px-12 text-term-caption-1 font-medium text-term-orange-default hover:opacity-90"
          >
            {t('page.perpsPro.accountActions.pending')}
            <DepositPendingBadge pendingCount={pending} />
          </button>
        )}
      </div>
    </section>
  );
}
