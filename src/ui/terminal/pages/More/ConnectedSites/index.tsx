import React, { useState } from 'react';
import { useRequest, useUnmountedRef } from 'ahooks';
import { message } from 'antd';
import { Trans, useTranslation } from 'react-i18next';
import type { ConnectedSite } from '@/background/service/permission';
import type { Account } from '@/background/service/preference';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { accountActions } from '@/ui/state/account';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { wallet } from '@/ui/wallet';
import { isSameAccount } from '@/utils/account';
import { findChain, waitForLocalMainnetList } from '@/utils/chain';
import { usePermissionStore } from '@/ui/state/permission';
import { preferenceActions } from '@/ui/state/preference';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import FallbackSiteLogo from '@/ui/component/FallbackSiteLogo';
import {
  RcIconChevronRightCC,
  RcIconPinCC,
  RcIconPinFillCC,
  RcIconConnectedSitesCC,
} from 'ui/assets/terminal';
import { useContactAlias } from '@/ui/state/contactBook';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { ValuePlaceholder } from '../../../components/ValuePlaceholder';
import { InfoTooltip } from '../../../components/InfoTooltip';
import { asking } from '../../../feedback/asking';
import { AccountLabel } from '../../../components/AccountLabel';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';
import { WalletAddressPicker } from '../../../components/AddressPicker/WalletAddressPicker';
import { NetworkSwitcher } from '../../../components/NetworkDialog/NetworkSwitcher';
import { useSetDappNetwork } from '../../../hooks/useSetDappNetwork';
import { TerminalDialog } from '../../../components/TerminalDialog';
import { SettingsCard, SettingsRetry } from '../SettingsCard';
import { UnlockedSettings } from '../UnlockedSettings';

export default function ConnectedSites() {
  const { t } = useTranslation();
  const title = t('page.terminal.more.connectedSites');
  return (
    <UnlockedSettings
      fallbackTitle={title}
      pending={<ConnectionsCard title={title} />}
    >
      <Connections title={title} />
    </UnlockedSettings>
  );
}

function ConnectedAddress({ account }: { account?: Account | null }) {
  const alias = useContactAlias(account?.address);
  if (!account) return <span>—</span>;
  return (
    <AccountLabel
      account={{
        ...account,
        alianName: alias || account.alianName || ellipsis(account.address),
      }}
      iconClassName="h-18 w-18"
      className="text-term-caption-2 font-medium"
    />
  );
}

function SiteIdentity({
  site,
  detail = false,
}: {
  site: ConnectedSite;
  detail?: boolean;
}) {
  const { t } = useTranslation();
  const host = site.origin.replace(/^https:\/\//i, '');
  const name =
    site.name && site.name !== host && site.name !== site.origin
      ? site.name
      : '';
  return (
    <span className="flex min-w-0 items-center gap-10">
      <FallbackSiteLogo
        url={site.icon}
        origin={site.origin}
        width={detail ? '38px' : '32px'}
        className="shrink-0 rounded-term-element"
      />
      <span className="min-w-0">
        <bdi
          title={site.origin}
          className={
            detail
              ? 'block break-all text-term-body-16 font-bold'
              : 'block truncate font-medium'
          }
        >
          {host}
        </bdi>
        {(name || site.isTop) && (
          <span className="mt-4 flex items-center gap-4 text-term-caption-1 text-term-text-body">
            {name && <bdi className="truncate">{name}</bdi>}
            {site.isTop && (
              <span className="shrink-0 text-term-brand-default">
                {name && '· '}
                {t('page.terminal.dapps.pinned')}
              </span>
            )}
          </span>
        )}
      </span>
    </span>
  );
}

function SiteChain({ chain }: Pick<ConnectedSite, 'chain'>) {
  const [failedLogo, setFailedLogo] = useState<string>();
  const network = chain && findChain({ enum: chain });
  const name = network?.name || chain || '—';
  return (
    <span className="flex min-w-0 items-center gap-6" title={name}>
      {network?.logo && failedLogo !== network.logo && (
        <img
          alt=""
          src={network.logo}
          onError={() => setFailedLogo(network.logo)}
          className="h-16 w-16 shrink-0 rounded-full object-contain"
        />
      )}
      <span className="truncate">{name}</span>
    </span>
  );
}

function Connections({ title }: { title: string }) {
  const { t } = useTranslation();
  const {
    websites,
    getWebsites,
    pinWebsite,
    unpinWebsite,
    removeWebsite,
    clearAll,
  } = usePermissionStore();
  const unmounted = useUnmountedRef();
  const current = useCurrentAccount();
  useSyncCurrentAccount();
  const [selectedOrigin, select] = useState<string>();
  const [busy, setBusy] = useState(false);
  // The permission service keeps recency order, not visit timestamps.
  const { data, error, refresh, loading } = useRequest(
    async () => {
      const [enabled] = await Promise.all([
        preferenceActions.getPreference('isEnabledDappAccount'),
        getWebsites(),
        accountActions.getCurrentAccountAsync(),
        waitForLocalMainnetList(),
      ]);
      return { perSite: !!enabled };
    },
    { refreshOnWindowFocus: true, focusTimespan: 0 }
  );
  if (!data && loading) return <ConnectionsCard title={title} />;
  if (error || !data)
    return (
      <SettingsCard title={title}>
        <SettingsRetry retry={refresh} />
      </SettingsCard>
    );
  const { perSite } = data;
  const pinned = websites
    .filter((site) => site.isTop)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const others = websites.filter((site) => !site.isTop);
  const sites = [...pinned, ...others];
  const selected =
    sites.find((item) => item.origin === selectedOrigin) ?? sites[0];
  const accountFor = (site: ConnectedSite) =>
    perSite && site.account?.address ? site.account : current;
  const columns = perSite
    ? 'grid-cols-[minmax(0,1fr)_28%_21%_16px]'
    : 'grid-cols-[minmax(0,1fr)_25%_16px]';
  const disabled = busy || loading;
  // Discard pending confirmations when a refreshed connection changes identity.
  const connectionKey = (site: ConnectedSite) => {
    const account = accountFor(site);
    return JSON.stringify([
      site.origin,
      site.chain,
      perSite,
      account?.address,
      account?.type,
      account?.brandName,
    ]);
  };

  const perform = async (action: () => Promise<void>, disconnect = false) => {
    if (disabled || !useWalletStatusStore.getState().isUnlocked) return;
    setBusy(true);
    try {
      await action();
      if (disconnect) {
        select(undefined);
        message.success(t('page.dashboard.recentConnection.disconnected'));
      }
    } catch {
      message.error(asking('dappChangeFailed', t('global.failed')));
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const changeMode = () =>
    perform(async () => {
      const active = () =>
        !unmounted.current && useWalletStatusStore.getState().isUnlocked;
      const [approval, enabled] = await Promise.all([
        wallet.getApproval(),
        wallet.getPreference('isEnabledDappAccount'),
      ]);
      if (!active()) return;
      // Re-applying the same global setting would overwrite all saved addresses.
      if (!!enabled !== perSite) return refresh();
      if (approval) {
        await wallet.rejectAllApprovals();
        if (!active()) return;
        const latest = await wallet.getPreference('isEnabledDappAccount');
        if (!active()) return;
        if (!!latest !== perSite) return refresh();
      }
      await preferenceActions.enableDappAccount(!perSite);
      if (active()) refresh();
    });

  return (
    <ConnectionsCard
      title={title}
      action={
        <AccountModeSwitch
          key={[
            perSite,
            current?.address,
            current?.type,
            current?.brandName,
          ].join(':')}
          enabled={perSite}
          disabled={disabled}
          onConfirm={changeMode}
        />
      }
    >
      {!selected ? (
        <p role="status" className="col-span-full text-term-text-body">
          {t('page.dashboard.recentConnection.noConnectedDapps')}
        </p>
      ) : (
        <>
          <div className="col-start-1 min-w-0">
            {/* Match the switch inset with 8px padding and the terminal's 4px scrollbar. */}
            <ul className="flex max-h-[448px] flex-col gap-4 overflow-y-auto overscroll-contain pr-8 [scrollbar-gutter:stable] max-[1120px]:max-h-[240px]">
              {sites.map((site) => (
                <li key={site.origin}>
                  <button
                    type="button"
                    aria-pressed={site.origin === selected.origin}
                    disabled={busy}
                    onClick={() => select(site.origin)}
                    className={cn(
                      'grid min-h-[58px] w-full items-center gap-12 rounded-term-element border border-solid border-transparent bg-term-card-bg-input px-12 py-8 text-left transition-colors aria-[pressed=false]:hover:bg-term-card-bg-small focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default aria-pressed:border-term-brand-default aria-pressed:bg-term-brand-2',
                      columns
                    )}
                  >
                    <SiteIdentity site={site} />
                    {perSite && <ConnectedAddress account={accountFor(site)} />}
                    <SiteChain chain={site.chain} />
                    <RcIconChevronRightCC
                      aria-hidden="true"
                      className="h-16 w-16 text-term-text-foot"
                    />
                  </button>
                </li>
              ))}
            </ul>
            <DisconnectAll
              key={others.map(connectionKey).join(',')}
              count={others.length}
              disabled={disabled}
              onConfirm={() => perform(clearAll, true)}
            />
          </div>
          <SiteDetails
            key={connectionKey(selected)}
            site={selected}
            account={accountFor(selected)}
            perSite={perSite}
            onSwitch={(action) => {
              select(selected.origin);
              return perform(async () => {
                await action();
                refresh();
              });
            }}
            disabled={disabled}
            onPin={() => {
              select(selected.origin);
              return perform(() =>
                selected.isTop
                  ? unpinWebsite(selected.origin)
                  : pinWebsite(selected.origin)
              );
            }}
            onDisconnect={() =>
              perform(() => removeWebsite(selected.origin), true)
            }
          />
        </>
      )}
    </ConnectionsCard>
  );
}

const disconnectClass =
  'mt-12 min-h-[44px] w-full rounded-term-element bg-term-brand-default px-12 font-medium hover:opacity-90 disabled:bg-term-brand-disable';

const disconnectAllClass =
  'mt-12 min-h-[44px] w-full rounded-term-element border border-solid border-term-red-disable px-12 font-medium text-term-red-default enabled:hover:bg-term-red-bg-1 disabled:opacity-50';

function ConnectionsCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <SettingsCard
      title={title}
      className="grid grid-cols-[minmax(0,1fr)_minmax(300px,36%)] gap-x-24 max-[1120px]:grid-cols-1"
      action={action ?? <AccountModeSwitch disabled />}
    >
      {children ?? (
        <>
          <div className="col-start-1 min-w-0" aria-busy="true">
            <div className="flex max-h-[448px] flex-col gap-4 overflow-hidden pr-12 max-[1120px]:max-h-[240px]">
              {Array.from({ length: 8 }, (_, index) => (
                <div
                  key={index}
                  className="flex min-h-[58px] items-center gap-10 rounded-term-element bg-term-card-bg-input px-12"
                >
                  <ValuePlaceholder className="h-32 w-32" />
                  <ValuePlaceholder className="w-1/3" />
                  <ValuePlaceholder className="ml-auto mr-32" />
                </div>
              ))}
            </div>
            <button type="button" disabled className={disconnectAllClass}>
              {t('page.dashboard.recentConnection.disconnectAll')}
            </button>
          </div>
          <DetailsPanel>
            <div className="flex h-40 items-center gap-10">
              <ValuePlaceholder className="h-[38px] w-[38px]" />
              <ValuePlaceholder className="w-1/2" />
            </div>
            <ValuePlaceholder className="my-12 block h-16" />
            <ConnectionFields />
            <button type="button" disabled className={disconnectClass}>
              {t('page.terminal.settings.disconnect')}
            </button>
          </DetailsPanel>
        </>
      )}
    </SettingsCard>
  );
}

function AccountModeSwitch({
  enabled,
  disabled,
  onConfirm,
}: {
  enabled?: boolean;
  disabled: boolean;
  onConfirm?: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const label = t('page.dashboard.settings.settings.enableDappAccount');
  const hint = t('page.dashboard.settings.DappAccount.desc');
  return (
    <div className="mr-12 ml-auto flex min-w-0 items-center gap-10 text-term-caption-2 text-term-text-body">
      <span className="flex min-w-0 items-center gap-4">
        {label}
        <InfoTooltip hint={hint} question="independentAddress" />
      </span>
      {enabled == null ? (
        <ValuePlaceholder className="h-20 w-[36px] rounded-full" />
      ) : (
        <button
          type="button"
          role="switch"
          aria-label={label}
          aria-checked={enabled}
          aria-haspopup="dialog"
          disabled={disabled}
          onClick={() => setOpen(true)}
          className="group flex h-20 w-[36px] shrink-0 items-center rounded-full bg-term-text-sec p-2 transition-colors enabled:hover:opacity-90 focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:opacity-50 aria-checked:bg-term-brand-default"
        >
          <span className="h-16 w-16 rounded-full bg-term-title-1 transition-transform group-aria-checked:translate-x-16 motion-reduce:transition-none" />
        </button>
      )}
      {open && onConfirm && (
        <TerminalDialog
          title={enabled ? t('page.terminal.settings.disableTitle') : label}
          onClose={() => setOpen(false)}
        >
          {(close) => (
            <div className="overflow-auto p-20 text-term-body-14">
              <p className="text-term-text-body">
                {enabled ? t('page.terminal.settings.disableWarning') : hint}
              </p>
              <ConfirmButtons
                enable={!enabled}
                disabled={disabled}
                cancel={() => close()}
                confirm={() => close(onConfirm)}
              />
            </div>
          )}
        </TerminalDialog>
      )}
    </div>
  );
}

function DisconnectAll({
  count,
  disabled,
  onConfirm,
}: {
  count: number;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const [confirmAll, setConfirmAll] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={disabled || !count}
        onClick={() => setConfirmAll(true)}
        className={disconnectAllClass}
      >
        {t('page.dashboard.recentConnection.disconnectAll')}
      </button>
      {confirmAll && (
        <TerminalDialog
          title={t('page.dashboard.recentConnection.disconnectAll')}
          onClose={() => setConfirmAll(false)}
        >
          {(close) => (
            <div className="overflow-auto p-20">
              <p>
                <Trans
                  count={count}
                  i18nKey="page.dashboard.recentConnection.disconnectRecentlyUsed.title"
                />
              </p>
              <p className="mt-8 text-term-caption-2 text-term-text-body">
                {t(
                  'page.dashboard.recentConnection.disconnectRecentlyUsed.description'
                )}
              </p>
              <ConfirmButtons
                disabled={disabled || !count}
                cancel={() => close()}
                confirm={() => close(onConfirm)}
              />
            </div>
          )}
        </TerminalDialog>
      )}
    </>
  );
}

function SiteDetails({
  site,
  account,
  perSite,
  onSwitch,
  disabled,
  onPin,
  onDisconnect,
}: {
  site: ConnectedSite;
  account?: Account | null;
  perSite: boolean;
  onSwitch: (action: () => Promise<void>) => void;
  disabled: boolean;
  onPin: () => void;
  onDisconnect: () => void;
}) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const unmounted = useUnmountedRef();
  const active = () =>
    !unmounted.current && useWalletStatusStore.getState().isUnlocked;
  const setDappNetwork = useSetDappNetwork();
  const switchConnection = (apply: (latest: ConnectedSite) => Promise<void>) =>
    onSwitch(async () => {
      const readConnection = async () => {
        const [latest, enabled, mainAccount] = await Promise.all([
          wallet.getConnectedSite(site.origin),
          wallet.getPreference('isEnabledDappAccount'),
          wallet.getCurrentAccount<Account>(),
        ]);
        if (!active()) return;
        const effective =
          enabled && latest?.account ? latest.account : mainAccount;
        if (
          !latest ||
          latest.origin !== site.origin ||
          latest.chain !== site.chain ||
          !!enabled !== perSite ||
          !effective ||
          !account ||
          !isSameAccount(effective, account)
        ) {
          message.error(asking('dappChangeFailed', t('global.failed')));
          return;
        }
        return latest;
      };
      const [latest, approval] = await Promise.all([
        readConnection(),
        wallet.getApproval(),
      ]);
      if (!active() || !latest) return;
      if (!approval) return apply(latest);
      // The old request cannot follow the switch. Re-read after dismissal
      // so setSite never restores a connection removed during that wait.
      await wallet.rejectAllApprovals();
      const refreshed = await readConnection();
      if (refreshed && active()) await apply(refreshed);
    });
  const PinIcon = site.isTop ? RcIconPinFillCC : RcIconPinCC;
  return (
    <DetailsPanel>
      <SiteIdentity site={site} detail />
      <button
        type="button"
        disabled={disabled}
        aria-pressed={site.isTop}
        onClick={onPin}
        className="my-12 flex items-center gap-4 text-term-caption-2 font-medium text-term-brand-default hover:underline disabled:opacity-50"
      >
        <PinIcon aria-hidden="true" className="h-16 w-16" />
        {t(
          site.isTop
            ? 'page.terminal.settings.unpin'
            : 'page.terminal.settings.pin'
        )}
      </button>
      <ConnectionFields
        origin={site.origin}
        chain={
          <NetworkSwitcher
            chainEnum={site.chain}
            address={account?.address}
            disabled={disabled || confirming || !account}
            onSelect={(chain) => {
              if (chain.enum === site.chain) return;
              switchConnection((latest) =>
                setDappNetwork({ ...latest, chain: chain.enum })
              );
            }}
          />
        }
        address={
          perSite ? (
            <button
              type="button"
              disabled={!account || disabled || confirming}
              aria-label={t('page.terminal.addressSwitcher.label')}
              aria-haspopup="dialog"
              aria-expanded={addressOpen}
              title={account?.address}
              onClick={() => setAddressOpen(true)}
              className="group flex min-h-[36px] min-w-0 items-center gap-4 rounded-term-element border border-solid border-term-card-bg-small bg-term-card-bg-small p-8 text-term-title-1 enabled:hover:border-term-line-card-sm disabled:opacity-50 aria-expanded:border-term-line-card-sm"
            >
              <ConnectedAddress account={account} />
              <img
                src={IconChevron}
                alt=""
                className="h-14 w-14 shrink-0 rotate-90 transition-transform group-aria-expanded:-rotate-90"
              />
            </button>
          ) : (
            <span>{t('page.terminal.settings.followCurrent')}</span>
          )
        }
      />
      {perSite && addressOpen && account && (
        <WalletAddressPicker
          value={account}
          onClose={() => setAddressOpen(false)}
          onSelect={(picked) => {
            if (isSameAccount(account, picked)) return;
            switchConnection(async () => {
              await wallet.setSiteAccount({
                origin: site.origin,
                account: picked,
              });
            });
          }}
        />
      )}
      {confirming && (
        <p
          className="mt-16 text-term-caption-2 leading-[20px] text-term-text-body"
          role="status"
        >
          {t('page.terminal.settings.warning')}
        </p>
      )}
      {confirming ? (
        <ConfirmButtons
          disabled={disabled}
          cancel={() => setConfirming(false)}
          confirm={onDisconnect}
        />
      ) : (
        <button
          type="button"
          disabled={disabled}
          className={disconnectClass}
          onClick={() => setConfirming(true)}
        >
          {t('page.terminal.settings.disconnect')}
        </button>
      )}
    </DetailsPanel>
  );
}

function DetailsPanel({ children }: React.PropsWithChildren) {
  const { t } = useTranslation();
  return (
    <aside className="min-w-0 border-l border-solid border-term-line pl-24 max-[1120px]:mt-24 max-[1120px]:border-l-0 max-[1120px]:border-t max-[1120px]:pt-20 max-[1120px]:pl-0">
      <h2 className="mb-20 flex items-center gap-8 text-term-caption-2 font-medium text-term-text-body">
        <RcIconConnectedSitesCC className="h-16 w-16" aria-hidden="true" />
        {t('page.terminal.settings.details')}
      </h2>
      {children}
    </aside>
  );
}

function ConnectionFields({
  origin = <ValuePlaceholder className="w-1/2" />,
  chain = <ValuePlaceholder />,
  address = <ValuePlaceholder />,
}: {
  origin?: React.ReactNode;
  chain?: React.ReactNode;
  address?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <dl className="grid grid-cols-[fit-content(36%)_minmax(0,1fr)] gap-10 rounded-term-element bg-term-card-bg-input p-12 text-term-caption-2 text-term-text-body">
      <dt>{t('page.terminal.settings.dapp')}</dt>
      <dd className="break-all text-right font-medium text-term-title-1">
        {origin}
      </dd>
      <dt className="self-center">{t('page.signTx.chain')}</dt>
      <dd className="flex min-h-[36px] min-w-0 items-center justify-end">
        {chain}
      </dd>
      <dt className="self-center">
        {t('page.terminal.settings.connectedAddress')}
      </dt>
      <dd className="flex min-h-[36px] min-w-0 items-center justify-end text-right">
        {address}
      </dd>
    </dl>
  );
}

function ConfirmButtons({
  enable = false,
  disabled,
  cancel,
  confirm,
}: {
  disabled: boolean;
  enable?: boolean;
  cancel: () => void;
  confirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="mt-12 flex gap-8">
      <button
        type="button"
        data-initial-focus
        disabled={disabled}
        className="min-h-[44px] flex-1 rounded-term-element bg-term-card-bg-small px-8 font-medium hover:bg-term-brand-1"
        onClick={cancel}
      >
        {t('global.Cancel')}
      </button>
      <button
        type="button"
        disabled={disabled}
        className={
          enable
            ? 'min-h-[44px] flex-1 rounded-term-element bg-term-brand-default px-8 font-medium hover:opacity-90 disabled:bg-term-brand-disable'
            : 'min-h-[44px] flex-1 rounded-term-element bg-term-red-bg-2 px-8 font-medium text-term-red-default hover:bg-term-red-bg-1 disabled:opacity-50'
        }
        onClick={confirm}
      >
        {t(
          enable
            ? 'page.dashboard.settings.DappAccount.button'
            : 'global.Confirm'
        )}
      </button>
    </div>
  );
}
