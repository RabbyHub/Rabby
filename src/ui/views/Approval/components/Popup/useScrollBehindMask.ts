import { useEffect } from 'react';

/**
 * Scrolls the sign page with the wheel while a popup's mask covers it.
 * The mask still blocks clicks, so what is being signed can't be edited.
 */
export const useScrollBehindMask = () => {
  useEffect(() => {
    const handleWheel = (event: WheelEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest?.('.rabby-drawer-mask')) return;
      document
        .querySelector('.approval-tx, .approval-text')
        ?.scrollBy({ top: event.deltaY });
    };
    window.addEventListener('wheel', handleWheel, { passive: true });
    return () => window.removeEventListener('wheel', handleWheel);
  }, []);
};
