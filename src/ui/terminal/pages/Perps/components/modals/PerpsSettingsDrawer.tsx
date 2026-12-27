import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useMemoizedFn } from 'ahooks';
import { useTranslation } from 'react-i18next';
import {
  UserAbstraction,
  UserAbstractionResp,
} from '@rabby-wallet/hyperliquid-sdk';
import {
  PERPS_ORDER_CONFIRM_SETTING_ORDER,
  PerpsOrderConfirmType,
} from '@/constant/perps';
import { useWallet } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as RcIconBackCC } from '@/ui/assets/back-cc.svg';
import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import { ReactComponent as RcIconArrowRightCC } from '@/ui/assets/arrow-right-cc.svg';
import { ReactComponent as RcIconLoginLoading } from '@/ui/assets/perps/IconLoginLoading.svg';
import { useTerminalPerpsStore as store } from '../../store';
import { useTerminalPerpsState } from '../../hooks/useTerminalPerpsState';
import { terminalPerpsToast as toast } from '../PerpsToast';
import { ReadOnly } from './controls';

type SettingsPage = 'home' | 'accountType' | 'orderConfirmations';

export const ACCOUNT_TYPE_OPTIONS = [
  {
    key: 'unified',
    abstraction: UserAbstraction.UNIFIED_ACCOUNT,
    labelKey: 'unifiedAccountLabel',
    shortLabelKey: 'unifiedAccountShortLabel',
    descKey: 'unifiedAccountDesc',
  },
  {
    key: 'manual',
    abstraction: UserAbstraction.DISABLED,
    labelKey: 'manualLabel',
    shortLabelKey: 'manualLabel',
    descKey: 'manualDesc',
  },
  {
    key: 'portfolioMargin',
    abstraction: UserAbstraction.PORTFOLIO_MARGIN,
    labelKey: 'portfolioMarginLabel',
    shortLabelKey: 'portfolioMarginLabel',
    descKey: 'portfolioMarginDesc',
  },
] as const;

export type PerpsAccountTypeOption = typeof ACCOUNT_TYPE_OPTIONS[number];

export function resolveAccountTypeOption(
  userAbstraction?: UserAbstractionResp
): PerpsAccountTypeOption {
  if (userAbstraction === UserAbstractionResp.unifiedAccount) {
    return ACCOUNT_TYPE_OPTIONS[0];
  }
  if (userAbstraction === UserAbstractionResp.portfolioMargin) {
    return ACCOUNT_TYPE_OPTIONS[2];
  }
  return ACCOUNT_TYPE_OPTIONS[1];
}

function SettingsSwitch({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={label}
      checked={checked}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.checked)}
      className="relative h-16 w-28 shrink-0 cursor-pointer appearance-none rounded-full bg-term-text-sec after:absolute after:top-2 after:left-2 after:h-12 after:w-12 after:rounded-full after:bg-term-title-1 after:transition-transform checked:bg-term-brand-default checked:after:translate-x-12"
    />
  );
}

function RadioCheck({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-solid',
        checked
          ? 'border-term-brand-default bg-term-brand-default text-term-title-1'
          : 'border-term-text-sec bg-transparent'
      )}
    >
      {checked && (
        <svg viewBox="0 0 12 12" className="h-10 w-10 fill-none stroke-current">
          <path
            d="M2.5 6.2L5 8.7L9.5 3.5"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
}

function SettingsHome({
  onNavigate,
}: {
  onNavigate: (page: 'accountType' | 'orderConfirmations') => void;
}) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const userAbstraction = store((s) => s.userAbstraction);
  const status = store((s) => s.userAbstractionStatus);
  const soundEnabled = store((s) => s.soundEnabled);
  const showPopularTradings = store((s) => s.showPopularTradings);

  const accountTypeLabel =
    status === 'error'
      ? 'Unavailable'
      : status === 'loading' && !userAbstraction
      ? '...'
      : t(
          `page.perpsPro.settings.accountTypeOption.${
            resolveAccountTypeOption(userAbstraction).shortLabelKey
          }`
        );

  const handleSoundChange = useMemoizedFn((checked: boolean) => {
    const prev = store.getState().soundEnabled;
    store.setState({ soundEnabled: checked });
    void wallet.setSoundEnabled(checked).catch((err) => {
      if (store.getState().soundEnabled === checked) {
        store.setState({ soundEnabled: prev });
      }
      toast.error(err);
    });
  });

  const handlePopularChange = useMemoizedFn((checked: boolean) => {
    const prev = store.getState().showPopularTradings;
    store.setState({ showPopularTradings: checked });
    void wallet.setPerpsShowPopularTradings(checked).catch((err) => {
      if (store.getState().showPopularTradings === checked) {
        store.setState({ showPopularTradings: prev });
      }
      toast.error(err);
    });
  });

  return (
    <div className="flex flex-col gap-24 px-20 py-12">
      <button
        type="button"
        onClick={() => onNavigate('accountType')}
        className="group flex w-full cursor-pointer items-center justify-between gap-12 border-0 bg-transparent p-0 text-left"
      >
        <span className="text-term-caption-2 text-term-title-1">
          {t('page.perpsPro.settings.accountType')}
        </span>
        <span className="flex shrink-0 items-center gap-4">
          <span className="text-term-caption-1 text-term-text-foot">
            {accountTypeLabel}
          </span>
          <RcIconArrowRightCC
            viewBox="0 0 20 20"
            className="shrink-0 h-16 w-16 text-term-text-foot group-hover:text-term-brand-default"
          />
        </span>
      </button>

      <div className="h-0 w-full border-t border-solid border-term-line" />

      <button
        type="button"
        onClick={() => onNavigate('orderConfirmations')}
        className="group flex w-full cursor-pointer items-center justify-between gap-12 border-0 bg-transparent p-0 text-left"
      >
        <span className="text-term-caption-2 text-term-title-1">
          {t('page.perpsPro.settings.orderConfirmations')}
        </span>
        <RcIconArrowRightCC
          viewBox="0 0 20 20"
          className="shrink-0 h-16 w-16 text-term-text-foot group-hover:text-term-brand-default"
        />
      </button>

      <div
        onClick={() => handleSoundChange(!soundEnabled)}
        className="flex cursor-pointer items-center justify-between gap-12"
      >
        <span className="text-term-caption-2 text-term-title-1">
          {t('page.perpsPro.settings.soundReminder')}
        </span>
        <SettingsSwitch
          checked={soundEnabled}
          label={t('page.perpsPro.settings.soundReminder')}
          onChange={handleSoundChange}
        />
      </div>

      <div
        onClick={() => handlePopularChange(!showPopularTradings)}
        className="flex cursor-pointer items-center justify-between gap-12"
      >
        <span className="text-term-caption-2 text-term-title-1">
          {t('page.perpsPro.settings.popularTradings')}
        </span>
        <SettingsSwitch
          checked={showPopularTradings}
          label={t('page.perpsPro.settings.popularTradings')}
          onChange={handlePopularChange}
        />
      </div>
    </div>
  );
}

function AccountTypePanel() {
  const { t } = useTranslation();
  const { isLogin, handleSetUserAbstraction } = useTerminalPerpsState();
  const userAbstraction = store((s) => s.userAbstraction);
  const status = store((s) => s.userAbstractionStatus);
  const ready = status === 'ready';
  const currentKey = ready
    ? resolveAccountTypeOption(userAbstraction).key
    : null;
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const pendingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleSelect = useMemoizedFn(async (option: PerpsAccountTypeOption) => {
    if (!isLogin || !ready || pendingRef.current || option.key === currentKey)
      return;
    pendingRef.current = true;
    setPendingKey(option.key);
    try {
      await handleSetUserAbstraction(option.abstraction);
    } catch {
      // Toast already surfaced in handleSetUserAbstraction.
    } finally {
      pendingRef.current = false;
      if (mountedRef.current) setPendingKey(null);
    }
  });

  return (
    <div className="flex flex-col gap-16 px-20 py-12">
      {!isLogin && <ReadOnly />}
      {status === 'error' && (
        <div
          role="alert"
          className="flex items-center justify-between gap-8 rounded-term-element bg-term-red-bg-1 px-12 py-8 text-term-caption-1 text-term-red-default"
        >
          <span>Could not load account mode.</span>
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent p-0 font-medium text-term-brand-default"
            onClick={() =>
              void store.getState().refreshUserAbstractionAndSpot()
            }
          >
            Retry
          </button>
        </div>
      )}
      <div className="flex flex-col gap-16">
        {ACCOUNT_TYPE_OPTIONS.map((option) => {
          const selected = option.key === currentKey;
          const pending = option.key === pendingKey;
          const clickable = isLogin && ready && !selected && !pendingKey;
          return (
            <button
              type="button"
              key={option.key}
              aria-pressed={selected}
              disabled={!isLogin || !ready || Boolean(pendingKey && !pending)}
              onClick={() => void handleSelect(option)}
              className={cn(
                'w-full rounded-term-element border border-solid bg-term-card-bg-large px-16 py-14 text-left transition-colors',
                selected
                  ? 'border-term-brand-default'
                  : 'border-term-line-card-lg hover:border-term-brand-4',
                clickable ? 'cursor-pointer' : 'cursor-default',
                (!isLogin || !ready) && 'opacity-60'
              )}
            >
              <div className="flex items-start gap-8">
                <div className="mt-2 flex h-16 w-16 shrink-0 items-center justify-center">
                  {pending ? (
                    <RcIconLoginLoading
                      viewBox="0 0 16 16"
                      className="shrink-0 h-16 w-16 animate-spin text-term-brand-default"
                    />
                  ) : (
                    <RadioCheck checked={selected} />
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-6">
                  <div className="text-term-caption-2 font-medium text-term-title-1">
                    {t(
                      `page.perpsPro.settings.accountTypeOption.${option.labelKey}`
                    )}
                  </div>
                  <div className="text-term-caption-1 leading-[18px] text-term-text-foot">
                    {t(
                      `page.perpsPro.settings.accountTypeOption.${option.descKey}`
                    )}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function OrderConfirmationsPanel() {
  const { t } = useTranslation();
  const wallet = useWallet();
  const orderConfirmations = store((s) => s.orderConfirmations);

  const handleChange = useMemoizedFn(
    (type: PerpsOrderConfirmType, enabled: boolean) => {
      const before = store.getState().orderConfirmations;
      const next = { ...before, [type]: enabled };
      store.setState({ orderConfirmations: next });
      void wallet.setPerpsOrderConfirmation(type, enabled).catch((err) => {
        if (store.getState().orderConfirmations === next) {
          store.setState({ orderConfirmations: before });
        }
        toast.error(err);
      });
    }
  );

  return (
    <div className="flex flex-col gap-24 px-20 py-12">
      {PERPS_ORDER_CONFIRM_SETTING_ORDER.map((type) => {
        const checked = orderConfirmations?.[type] !== false;
        const label = t(`page.perpsPro.settings.orderConfirmationRow.${type}`);
        return (
          <div
            key={type}
            onClick={() => handleChange(type, !checked)}
            className="flex cursor-pointer items-center justify-between gap-12"
          >
            <span className="text-term-caption-2 text-term-title-1">
              {label}
            </span>
            <SettingsSwitch
              checked={checked}
              label={label}
              onChange={(next) => handleChange(type, next)}
            />
          </div>
        );
      })}
    </div>
  );
}

export function PerpsSettingsDrawer({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [page, setPage] = useState<SettingsPage>('home');
  const ref = useRef<HTMLDialogElement>(null);
  const down = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);

  const title =
    page === 'accountType'
      ? t('page.perpsPro.settings.accountTypeTitle')
      : page === 'orderConfirmations'
      ? t('page.perpsPro.settings.orderConfirmationsTitle')
      : t('page.perpsPro.settings.title');

  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="my-0 mr-0 ml-auto h-dvh max-h-dvh w-[400px] max-w-[calc(100vw-24px)] overflow-hidden border-0 border-l border-solid border-term-line-card-sm bg-term-bg-1 p-0 font-term text-term-body-14 text-term-title-1 backdrop:bg-term-mask"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        down.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (down.current && e.target === e.currentTarget) onClose();
        down.current = false;
      }}
    >
      <div className="flex h-full flex-col bg-term-bg-1">
        <header className="flex h-[56px] shrink-0 items-center gap-8 px-20">
          {page !== 'home' && (
            <button
              type="button"
              aria-label="Back"
              onClick={() => setPage('home')}
              className="flex shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-term-title-1 hover:text-term-brand-default"
            >
              <RcIconBackCC
                viewBox="0 0 20 20"
                className="shrink-0 h-20 w-20"
              />
            </button>
          )}
          <h2 className="m-0 truncate text-term-title-20 font-medium text-term-title-1">
            {title}
          </h2>
          <button
            type="button"
            aria-label={t('global.closeButton')}
            onClick={onClose}
            className="ml-auto flex shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-term-text-body hover:text-term-brand-default"
          >
            <RcIconCloseCC viewBox="0 0 20 20" className="shrink-0 h-20 w-20" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {page === 'home' ? (
            <SettingsHome onNavigate={setPage} />
          ) : page === 'accountType' ? (
            <AccountTypePanel />
          ) : (
            <OrderConfirmationsPanel />
          )}
        </div>
      </div>
    </dialog>
  );
}
