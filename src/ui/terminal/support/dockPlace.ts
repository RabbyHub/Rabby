import { useCallback, useEffect, useState } from 'react';

/** Where the entry stands: its distance from the window's right and bottom. */
export type DockPlace = { right: number; bottom: number };

type Size = { width: number; height: number };

export const DOCK_ENTRY_SIZE = 40;
/** The least distance kept from every edge of the window. */
const EDGE = 8;
/** 24px inside the product panel, which is itself inset by 20px. */
const DEFAULT_PLACE: DockPlace = { right: 44, bottom: 44 };

// Kept in this page's localStorage: a layout choice for the terminal, not
// data the wallet needs.
const STORAGE_KEY = 'rabby:terminal:dock-place';

/**
 * Where to draw the entry and what is open with it.
 *
 * - The place is brought inside the window, so the entry is never lost after
 *   the window shrinks.
 * - The dock is tied to the two window edges nearest the entry (`atLeft`,
 *   `atTop`), so what opens grows towards the middle. `x` and `y` are the
 *   distances from those two edges.
 * - `open` is the size of what is open, the entry included when it is still
 *   shown. It is moved in as far as it needs to fit.
 */
export const layoutDock = ({
  place,
  viewport,
  open,
}: {
  place: DockPlace;
  viewport: Size;
  open?: Size | null;
}) => {
  const { width, height } = viewport;
  const fit = (value: number, room: number) =>
    Math.max(EDGE, Math.min(value, room - EDGE));
  const right = fit(place.right, width - DOCK_ENTRY_SIZE);
  const bottom = fit(place.bottom, height - DOCK_ENTRY_SIZE);
  const atLeft = width - right - DOCK_ENTRY_SIZE / 2 < width / 2;
  const atTop = height - bottom - DOCK_ENTRY_SIZE / 2 < height / 2;
  let x = atLeft ? width - right - DOCK_ENTRY_SIZE : right;
  let y = atTop ? height - bottom - DOCK_ENTRY_SIZE : bottom;
  if (open) {
    x = Math.max(EDGE, Math.min(x, width - open.width - EDGE));
    y = Math.max(EDGE, Math.min(y, height - open.height - EDGE));
  }
  return { x, y, atLeft, atTop };
};

const readPlace = (): DockPlace => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Number.isFinite(saved?.right) && Number.isFinite(saved?.bottom)) {
      return { right: saved.right, bottom: saved.bottom };
    }
  } catch {
    // An unreadable value counts as no place.
  }
  return DEFAULT_PLACE;
};

/** The entry's place, which stays where the user left it on every page. */
export const useDockPlace = () => {
  const [place, setPlace] = useState(readPlace);

  // Another terminal tab moved the entry.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        setPlace(readPlace());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const savePlace = useCallback((next: DockPlace) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage full or blocked: the place still applies until reload.
    }
    setPlace(next);
  }, []);

  return { place, savePlace };
};
