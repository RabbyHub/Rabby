/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import { useEffect, useState } from 'react';
import { useWallet } from 'ui/utils';
import { useAsyncSwitch } from './useAsyncSwitch';

/** Props for the Perps floating widget Switch, read from and saved to the background. */
export const usePerpsWidgetSwitch = () => {
  const wallet = useWallet();
  const [enabled, setEnabled] = useState(false);

  const [busy, onChange] = useAsyncSwitch(async (checked: boolean) => {
    await wallet.setPerpsWidgetEnabled(checked);
    setEnabled(checked);
  });

  useEffect(() => {
    wallet
      .getPerpsWidgetEnabled()
      .then((v) => setEnabled(!!v))
      .catch(() => {});
  }, [wallet]);

  return {
    checked: enabled,
    disabled: busy,
    loading: busy,
    onChange,
  };
};
