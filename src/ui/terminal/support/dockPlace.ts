import { useCallback, useEffect, useState } from 'react';

/** Where something stands: its distance from the window's right and bottom. */
export type DockPlace = { right: number; bottom: number };

export type DockSize = { width: number; height: number };

const ENTRY_LENGTH = 44;
export const DOCK_ENTRY_SIZE: DockSize = {
  width: ENTRY_LENGTH,
  height: ENTRY_LENGTH,
};
/** The least distance kept from every edge of the window. */
const EDGE = 8;
/** The conversation never comes nearer than this to the window's size. */
const PANEL_MARGIN = 48;

/**
 * The conversation's size, which follows the window's: 30% of its width
 * (400 to 480) and 72% of its height (560 to 760). Its foot holds more than
 * an input, and the messages need the room above it.
 */
export const panelSize = ({ width, height }: DockSize): DockSize => {
  const within = (least: number, value: number, most: number) =>
    Math.min(Math.max(least, Math.round(value)), most);
  return {
    width: Math.min(within(400, width * 0.3, 480), width - PANEL_MARGIN),
    height: Math.min(within(560, height * 0.72, 760), height - PANEL_MARGIN),
  };
};
/** 24px inside the product panel, which is itself inset by 20px. */
export const DEFAULT_ENTRY_PLACE: DockPlace = { right: 44, bottom: 44 };

// Kept in this page's localStorage: layout choices for the terminal, not
// data the wallet needs.
export const ENTRY_PLACE_KEY = 'rabby:terminal:dock-place';
export const PANEL_PLACE_KEY = 'rabby:terminal:dock-panel-place';

/**
 * Brings a place inside the window, so that nothing is lost beyond its edges
 * after a drag or after the window shrinks.
 */
export const fitPlace = (
  { right, bottom }: DockPlace,
  size: DockSize,
  viewport: DockSize
): DockPlace => {
  const fit = (value: number, room: number) =>
    Math.max(EDGE, Math.min(value, room - EDGE));
  return {
    right: fit(right, viewport.width - size.width),
    bottom: fit(bottom, viewport.height - size.height),
  };
};

/**
 * Where the conversation opens until the user moves it: over the entry, from
 * the entry's outer corner towards the middle of the window.
 */
export const placeByEntry = (
  entry: DockPlace,
  size: DockSize,
  viewport: DockSize
): DockPlace => {
  const { right, bottom } = fitPlace(entry, DOCK_ENTRY_SIZE, viewport);
  const half = ENTRY_LENGTH / 2;
  const atLeft = viewport.width - right - half < viewport.width / 2;
  const atTop = viewport.height - bottom - half < viewport.height / 2;
  return fitPlace(
    {
      right: atLeft ? right + ENTRY_LENGTH - size.width : right,
      bottom: atTop ? bottom + ENTRY_LENGTH - size.height : bottom,
    },
    size,
    viewport
  );
};

/**
 * How the conversation folds into its entry, as a window into its icon: the
 * scale that brings its longer side down to the entry's, and the point of
 * the conversation that stays still on the way, measured from its top left
 * corner. Scaled about that point, its middle ends on the entry's middle,
 * wherever the two were left.
 */
export const foldToEntry = (
  entry: DockPlace,
  panel: DockPlace,
  size: DockSize
) => {
  const scale = ENTRY_LENGTH / Math.max(size.width, size.height);
  const half = ENTRY_LENGTH / 2;
  /** From where the entry's middle is, along one side of the conversation. */
  const still = (middle: number, length: number) =>
    (middle - (scale * length) / 2) / (1 - scale);
  return {
    scale,
    x: still(size.width + panel.right - entry.right - half, size.width),
    y: still(size.height + panel.bottom - entry.bottom - half, size.height),
  };
};

const readPlace = (key: string): DockPlace | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (Number.isFinite(saved?.right) && Number.isFinite(saved?.bottom)) {
      return { right: saved.right, bottom: saved.bottom };
    }
  } catch {
    // An unreadable value counts as no place.
  }
  return null;
};

/** A place that stays where the user left it, or null before that. */
export const useSavedPlace = (key: string) => {
  const [place, setPlace] = useState(() => readPlace(key));

  // Another terminal tab moved it.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setPlace(readPlace(key));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);

  const savePlace = useCallback(
    (next: DockPlace) => {
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage full or blocked: the place still applies until reload.
      }
      setPlace(next);
    },
    [key]
  );

  return [place, savePlace] as const;
};
