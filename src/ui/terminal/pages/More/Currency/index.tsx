import React, { useState } from 'react';
import { useRequest } from 'ahooks';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { useCurrency } from '@/ui/hooks/useCurrency';
import { useCurrencyOptions } from '@/ui/hooks/useCurrencyOptions';
import { useCurrencyStore } from '@/ui/state/currency';
import { ValuePlaceholder } from '../../../components/ValuePlaceholder';
import { asking } from '../../../feedback/asking';
import { RcIconSearchCC } from 'ui/assets/terminal';
import {
  SettingsCard,
  SettingsGrid,
  SettingsOption,
  SettingsRetry,
} from '../SettingsCard';

function CurrencyLogo({ src, symbol }: { src: string; symbol: string }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img
      src={src}
      alt=""
      className="h-24 w-24 shrink-0 rounded-full object-cover"
      onError={() => setFailed(true)}
    />
  ) : (
    <span
      aria-hidden="true"
      className="grid h-24 min-w-24 shrink-0 place-items-center rounded-full bg-term-brand-1 px-4 text-term-caption-1"
    >
      {symbol}
    </span>
  );
}

export default function Currency() {
  const { t, i18n } = useTranslation();
  const [keyword, setKeyword] = useState('');
  const [saving, setSaving] = useState(false);
  const {
    currencyCode,
    currencyList,
    syncCurrencyList,
    setCurrentCurrency,
  } = useCurrency();
  const options = useCurrencyOptions(currencyList, currencyCode, keyword);
  const selected = currencyList.find((item) => item.code === currencyCode);
  const { loading, run } = useRequest(async (force = false) => {
    await useCurrencyStore.persist.hydrate();
    await syncCurrencyList(force);
  });

  const select = async (code: string) => {
    if (saving || currencyCode === code) return;
    setSaving(true);
    try {
      setCurrentCurrency(code);
      await useCurrencyStore.persist.flush();
    } catch {
      // The store restores its background snapshot on a failed write.
      message.error(asking('settingNotSaved', t('global.failed')));
    } finally {
      setSaving(false);
    }
  };

  const searchLabel = t('page.dashboard.settings.settings.searchCurrency');
  return (
    <SettingsCard title={t('page.terminal.more.currency')}>
      <label className="mb-16 flex h-40 w-full max-w-[360px] items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 text-term-text-foot focus-within:border-term-brand-default">
        <RcIconSearchCC className="h-16 w-16 shrink-0" />
        <input
          type="search"
          autoComplete="off"
          spellCheck={false}
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          className="h-full min-w-0 flex-1 bg-transparent text-term-title-1 outline-none placeholder:text-term-text-foot"
        />
      </label>
      {!currencyList.length && loading ? (
        <SettingsGrid>
          {Array.from({ length: 12 }, (_, index) => (
            <SettingsOption
              key={index}
              selected={false}
              disabled
              aria-hidden="true"
            >
              <ValuePlaceholder className="h-24 w-24 rounded-full" />
              <ValuePlaceholder />
            </SettingsOption>
          ))}
        </SettingsGrid>
      ) : !currencyList.length ? (
        <SettingsRetry retry={() => run(true)} />
      ) : !options.length ? (
        <p role="status" className="text-term-text-body">
          {t('page.dashboard.noData')}
        </p>
      ) : (
        <SettingsGrid>
          {options.map(({ code, symbol, logo_url }) => (
            <SettingsOption
              key={code}
              selected={code === currencyCode}
              disabled={saving}
              onClick={() => select(code)}
            >
              <CurrencyLogo key={logo_url} src={logo_url} symbol={symbol} />
              {code} ({symbol})
            </SettingsOption>
          ))}
        </SettingsGrid>
      )}
      {selected && selected.code !== 'USD' && selected.usd_rate > 0 && (
        <p
          role="status"
          className="mt-16 text-term-caption-2 text-term-text-body tabular-nums"
        >
          {t('page.terminal.settings.rate', {
            rate: new Intl.NumberFormat(i18n.language, {
              maximumSignificantDigits: 6,
            }).format(selected.usd_rate),
            code: selected.code,
          })}
        </p>
      )}
    </SettingsCard>
  );
}
