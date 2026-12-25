import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DEX } from '@/constant';
import type { CHAINS_ENUM } from '@/types/chain';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import { swapSources } from './quotes';

const key = 'rabby:terminal:swap:disabledDexIds';
function readDisabled(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(saved))
      return saved.filter((id) => typeof id === 'string');
  } catch {
    // Storage may be unavailable in a private window.
  }
  return [];
}

export function useSwapSources(chain: CHAINS_ENUM) {
  const [disabled, setDisabled] = useState(readDisabled);
  const query = useQuery({
    ...openapiQueryOptions('getSupportedDEXList', []),
    staleTime: 60_000,
  });
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === key) setDisabled(readDisabled());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const ids = swapSources(query.data?.dex_list ?? Object.keys(DEX), DEX, chain);
  return {
    enabled: ids.filter((id) => !disabled.includes(id)),
    disabled: ids.filter((id) => disabled.includes(id)),
    toggle(id: keyof typeof DEX) {
      const next = disabled.includes(id)
        ? disabled.filter((item) => item !== id)
        : [...disabled, id];
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Keep the selection for this page even if storage is full.
      }
      setDisabled(next);
    },
  };
}
