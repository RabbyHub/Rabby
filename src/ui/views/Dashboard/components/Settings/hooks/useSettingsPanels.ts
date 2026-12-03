import { useState } from 'react';
import { useMemoizedFn } from 'ahooks';
import type { SettingsPanelKey } from '../types';

/**
 * Open flags for the panels that slide over the settings list. Every panel
 * keeps its own flag, exactly like separate `useState`s would: opening one
 * never closes another.
 */
export const useSettingsPanels = () => {
  const [openMap, setOpenMap] = useState<
    Partial<Record<SettingsPanelKey, boolean>>
  >({});

  const setPanelOpen = useMemoizedFn(
    (key: SettingsPanelKey, nextOpen: boolean) => {
      setOpenMap((prev) =>
        !!prev[key] === nextOpen ? prev : { ...prev, [key]: nextOpen }
      );
    }
  );

  const open = useMemoizedFn((key: SettingsPanelKey) =>
    setPanelOpen(key, true)
  );
  const close = useMemoizedFn((key: SettingsPanelKey) =>
    setPanelOpen(key, false)
  );
  const isOpen = (key: SettingsPanelKey) => !!openMap[key];

  return { isOpen, open, close };
};
