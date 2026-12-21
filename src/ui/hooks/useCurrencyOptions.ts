import { useMemo } from 'react';
import type { CurrencyItem } from '@/background/service/openapi';

export function useCurrencyOptions(
  currencyList: CurrencyItem[],
  code: string,
  keyword: string
) {
  const sortedList = useMemo(() => {
    const topCodes = Array.from(new Set([code, 'BTC', 'ETH', 'USD', 'EUR']));

    const topList = topCodes.map((code) =>
      currencyList.find((item) => item.code === code)
    );

    const rest = currencyList
      .filter((item) => !topCodes.includes(item.code))
      .sort((a, b) => a.code.localeCompare(b.code));

    return [...topList, ...rest].filter(Boolean) as CurrencyItem[];
  }, [code, currencyList]);

  return useMemo(() => {
    const text = keyword.trim().toLowerCase();
    if (!text) {
      return sortedList;
    }

    return sortedList.filter((item) => {
      return (
        item.code.toLowerCase().includes(text) ||
        item.symbol.toLowerCase().includes(text)
      );
    });
  }, [keyword, sortedList]);
}
