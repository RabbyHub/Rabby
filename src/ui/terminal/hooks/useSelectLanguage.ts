import { useState } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { addResourceBundle, changeLanguage } from '@/i18n';
import { preferenceActions } from '@/ui/state/preference';
import { wallet } from '@/ui/wallet';
import { asking } from '../feedback/asking';

/** The language in use and how to change it, for the whole extension. */
export function useSelectLanguage() {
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
      message.error(asking('settingNotSaved', t('global.failed')));
    } finally {
      setSaving(false);
    }
  };

  return { locale, saving, select };
}
