import React, { useState } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { LANGS } from 'consts';
import { addResourceBundle, changeLanguage } from '@/i18n';
import { preferenceActions } from '@/ui/state/preference';
import { wallet } from '@/ui/wallet';

export default function Language() {
  const { t, i18n } = useTranslation();
  const [saving, setSaving] = useState(false);
  const locale = i18n.language || 'en';

  const select = async (code: string) => {
    if (saving || code === locale) return;
    setSaving(true);
    try {
      await addResourceBundle(code);
      await preferenceActions.switchLocale(code);
    } catch {
      // switchLocale optimistically updates the UI before persisting.
      const saved = await wallet.getLocale().catch(() => locale);
      preferenceActions.setField({ locale: saved });
      changeLanguage(saved);
      message.error(t('global.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-24 font-term text-term-title-1">
      <h1 className="mb-24 text-term-title-20 font-bold text-term-title-1">
        {t('page.terminal.more.language')}
      </h1>
      <div className="grid grid-cols-3 gap-8 max-[1080px]:grid-cols-2 max-[520px]:grid-cols-1">
        {LANGS.map(({ code, name }) => (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={locale === code}
            disabled={saving}
            onClick={() => select(code)}
            className="min-h-[56px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-16 py-8 text-left text-term-body-14 font-medium break-words hover:bg-term-card-bg-small aria-pressed:border-term-brand-default aria-pressed:bg-term-brand-2"
          >
            {name}
          </button>
        ))}
      </div>
    </section>
  );
}
