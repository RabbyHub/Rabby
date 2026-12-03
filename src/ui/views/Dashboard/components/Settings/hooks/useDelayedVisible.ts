/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import { useEffect, useState } from 'react';
import { useMemoizedFn } from 'ahooks';

const SHOW_DELAY_MS = 100;
const HIDE_DELAY_MS = 500;

/**
 * Open/close timing shared by the panels that slide over the settings list.
 *
 * The parent's `visible` toggles the panel's `hidden` class right away, while
 * the returned `isVisible` (the `show` class that drives the CSS transition)
 * follows it 100ms later so the panel can animate in. `hideThen` starts the
 * slide-out and runs `callback` (usually the parent's close handler) once the
 * 500ms animation has finished.
 */
export const useDelayedVisible = (visible: boolean) => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    setTimeout(() => {
      setIsVisible(visible);
    }, SHOW_DELAY_MS);
  }, [visible]);

  const hideThen = useMemoizedFn((callback: () => void) => {
    setIsVisible(false);
    setTimeout(() => {
      callback();
    }, HIDE_DELAY_MS);
  });

  return { isVisible, setIsVisible, hideThen };
};
