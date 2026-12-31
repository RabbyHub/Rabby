import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWallet } from '@/ui/utils';
import { PerpsDialog } from '../../modals/PerpsDialog';
import { useTerminalPerpsStore as store } from '../../../store';
import { terminalPerpsToast } from '../../PerpsToast';
import { secondary } from '../../modals/controls';
import { primary } from './TradingButtons';
import { PanelInput } from './PanelControls';

function Editor({ onCancel }: { onCancel: () => void }) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const label = (key: string) =>
    t('page.perpsPro.tradingPanel.slippagePage.' + key);
  const [value, setValue] = useState(() =>
    (store.getState().marketSlippage * 100).toFixed(2)
  );
  const [saving, setSaving] = useState(false);
  const n = Number(value);
  const error =
    value !== '' && Number.isFinite(n)
      ? n >= 100
        ? label('maxError')
        : n <= 0
        ? label('minError')
        : ''
      : '';
  function handleBlur() {
    if (value === '' || !Number.isFinite(n)) {
      setValue((store.getState().marketSlippage * 100).toFixed(2));
      return;
    }
    if (n > 0 && n < 100 && n === Number(n.toFixed(2))) setValue(n.toFixed(2));
  }
  async function save() {
    if (saving || !(n > 0 && n < 100)) return;
    setSaving(true);
    try {
      await wallet.setMarketSlippage(n / 100);
      store.setState({ marketSlippage: n / 100 });
      onCancel();
    } catch (e) {
      terminalPerpsToast.error(e);
      setSaving(false);
    }
  }
  return (
    <PerpsDialog
      dismissDisabled={saving}
      title={label('title')}
      onClose={onCancel}
    >
      <div className="grid gap-16 p-20">
        <p className="text-term-text-body">{label('description')}</p>
        <label className="grid gap-6">
          {label('maxSlippage')}
          <PanelInput
            suffix="%"
            value={value}
            onBlur={handleBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            onChange={(e) => {
              if (/^\d*\.?\d*$/.test(e.target.value)) setValue(e.target.value);
            }}
          />
        </label>
        {error && (
          <p role="alert" className="text-term-red-default">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-12">
          <button
            type="button"
            className={secondary + ' cursor-pointer'}
            disabled={saving}
            onClick={onCancel}
          >
            {t('global.Cancel')}
          </button>
          <button
            type="button"
            className={primary + ' cursor-pointer'}
            disabled={saving || !value || !Number.isFinite(n) || !!error}
            onClick={save}
          >
            {t('global.confirm')}
          </button>
        </div>
      </div>
    </PerpsDialog>
  );
}
export function EditMarketSlippageModal({
  visible,
  onCancel,
}: {
  visible: boolean;
  onCancel: () => void;
}) {
  const slippage = store((s) => s.marketSlippage);
  return visible ? <Editor key={slippage} onCancel={onCancel} /> : null;
}
