import React, { useEffect, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useWallet } from '@/ui/utils';
import { getErrorMessage } from '../../utils';
import { PerpsTip, PerpsCheckbox } from '../common';
import { terminalPerpsToast as toast } from '../PerpsToast';
export function FloatingWidgetToggle() {
  const wallet = useWallet();
  const { t } = useTranslation();
  const busyRef = useRef(false);
  const [enabled, setEnabled] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    void wallet.getPerpsWidgetEnabled().then(
      (value) => {
        if (active) setEnabled(value);
      },
      () => {
        if (active) setEnabled(false);
      }
    );
    return () => {
      active = false;
    };
  }, [wallet]);
  async function toggle() {
    if (busyRef.current) return;
    busyRef.current = true;
    setSaving(true);
    try {
      await wallet.setPerpsWidgetEnabled(!enabled);
      setEnabled(!enabled);
      toast.success({
        title: t(
          enabled
            ? 'page.perpsPro.userInfo.floatingWidget.disabledToastTitle'
            : 'page.perpsPro.userInfo.floatingWidget.enabledToastTitle'
        ),
        description: enabled
          ? ''
          : t('page.perpsPro.userInfo.floatingWidget.enabledToastDescription'),
      });
    } catch (e) {
      toast.error(
        getErrorMessage(
          e,
          t('page.perpsPro.userInfo.floatingWidget.updateFailed')
        )
      );
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }
  return (
    <div className="flex shrink-0 items-center gap-6 text-term-text-foot">
      <PerpsCheckbox
        checked={!!enabled}
        disabled={saving || enabled === undefined}
        onChange={() => {
          void toggle();
        }}
      >
        <span>{t('page.perpsPro.userInfo.floatingWidget.label')}</span>
      </PerpsCheckbox>
      <PerpsTip hint={t('page.perpsPro.userInfo.floatingWidget.tooltip')} />
    </div>
  );
}
