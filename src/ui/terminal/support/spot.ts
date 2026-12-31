import { useEffect } from 'react';
import { useMemoizedFn } from 'ahooks';
import { create } from 'zustand';

/**
 * The places inside pages that an answer can open, besides the pages
 * themselves (see `linkedPlace` in ./pages). The list is closed: an answer
 * picks one of these by name and passes nothing along with it.
 */
export type SpotId =
  | 'assets#pending'
  | 'assets#receive'
  | 'more/gas-account#withdraw';

/** A spot waits this long for its page to be ready, then it is dropped. */
const SPOT_LIFE_MS = 10_000;

const useSpotStore = create<{ spot: SpotId | null }>(() => ({ spot: null }));
let expiry: number | undefined;

/** Called on the way to the page of a spot, which opens it (see `useSpot`). */
export const headForSpot = (spot: SpotId) => {
  window.clearTimeout(expiry);
  useSpotStore.setState({ spot });
  expiry = window.setTimeout(
    () => useSpotStore.setState({ spot: null }),
    SPOT_LIFE_MS
  );
};

/**
 * For the page of a spot: opens it once, when an answer led here, whether
 * the page was already shown or not.
 *
 * What opening means is the page's own business, and no more than its own
 * button does: a view or a form. Nothing is signed or submitted by it.
 */
export const useSpot = (spot: SpotId, open: () => void, ready = true) => {
  const waiting = useSpotStore((state) => state.spot === spot);
  const arrive = useMemoizedFn(open);
  useEffect(() => {
    if (!waiting || !ready) return;
    useSpotStore.setState({ spot: null });
    arrive();
  }, [waiting, ready, arrive]);
};
