import { useCallback, useEffect, useState } from 'react';
import { findDapp } from './catalog';

// Kept in this page's localStorage: pins are a layout choice for the
// terminal, not data the wallet needs. The popup's dapp favorites
// (ConnectedSite.isFavorite) are separate.
const STORAGE_KEY = 'rabby:terminal:pinned-dapps';

const readPins = (): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(saved)) {
      // Ids of sites since dropped from the catalog are left out.
      return saved.filter((id) => typeof id === 'string' && findDapp(id));
    }
  } catch {
    // An unreadable value counts as no pins.
  }
  return [];
};

/** Pinned site ids, the most recently pinned first. */
export const usePinnedDapps = () => {
  const [pinned, setPinned] = useState(readPins);

  // Another terminal tab pinned or unpinned a site.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        setPinned(readPins());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const togglePin = useCallback((id: string) => {
    const current = readPins();
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [id, ...current];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage full or blocked: the pin still applies until reload.
    }
    setPinned(next);
  }, []);

  return { pinned, togglePin };
};
