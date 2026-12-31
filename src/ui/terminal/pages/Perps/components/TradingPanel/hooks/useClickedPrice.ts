import { useEffect } from 'react';
import { useMemoizedFn } from 'ahooks';
import { useTerminalPerpsStore as store } from '../../../store';

// Subscribe only while the relevant form is mounted. Do not replay old clicks.
export function useClickedPrice(onPrice: (price: string) => void) {
  const handle = useMemoizedFn(onPrice);
  useEffect(
    () =>
      store.subscribe((state, previous) => {
        const event = state.clickedOrderBookPrice;
        if (
          event &&
          event !== previous.clickedOrderBookPrice &&
          state.selectedCoin === previous.selectedCoin
        )
          handle(event.price);
      }),
    [handle]
  );
}
