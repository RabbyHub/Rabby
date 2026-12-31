import { useState } from 'react';
import { useTerminalPerpsStore as store } from '../../../store';
import { getTerminalPerpsSDK, assertCurrentSDK } from '../../../sdk';
export function useOrderSubmit<T>(execute: (order: T) => Promise<unknown>) {
  const [loading, setLoading] = useState(false);
  async function runAsync(order: T) {
    const sdk = getTerminalPerpsSDK();
    const { selectedCoin, orderType, currentAccount } = store.getState();
    setLoading(true);
    try {
      await execute(order);
      assertCurrentSDK(sdk);
      const state = store.getState();
      if (
        selectedCoin === state.selectedCoin &&
        orderType === state.orderType &&
        currentAccount === state.currentAccount
      )
        state.resetTradingState();
    } finally {
      setLoading(false);
    }
  }
  return { loading, runAsync };
}
