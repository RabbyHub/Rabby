import React from 'react';
import { useTerminalPerpsStore as store } from '../../store';
import { Pair } from '../common';
export function About() {
  const selectedTokenDetail = store((s) => s.selectedTokenDetail);
  const selectedCoin = store((s) => s.selectedCoin);
  const selectedMarket = store((s) => s.marketDataMap[selectedCoin]);
  if (selectedTokenDetail?.name !== selectedCoin)
    return (
      <div role="status" className="mx-auto my-32 text-term-text-foot">
        …
      </div>
    );
  if (!selectedTokenDetail?.description) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-20 py-32">
      <div className="text-term-title-20 font-bold">
        <Pair coin={selectedCoin} market={selectedMarket} />
      </div>
      <div className="mt-12 w-full max-w-[460px] text-center text-term-caption-2 text-term-text-foot whitespace-normal break-words">
        {selectedTokenDetail.description}
      </div>
    </div>
  );
}
