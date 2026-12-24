import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  usePerpsNav,
  MarketTarget,
} from '../../hooks/useTerminalPerpsModalNav';
import {
  useTerminalPerpsOrders,
  useTerminalPerpsTradingState,
} from '../../hooks/useTerminalPerpsTrading';
import { Pair } from '../common';
import { cn } from '@/ui/utils/cn';
import { ActionPanel, card, Row } from './controls';
export function MarginModeModal(target: MarketTarget) {
  const data = useTerminalPerpsTradingState(target.coin);
  return (
    <ModeEditor key={data.market?.name + data.effectiveMarginMode} {...data} />
  );
}
function ModeEditor({
  leverage,
  effectiveMarginMode,
  market,
  position,
}: ReturnType<typeof useTerminalPerpsTradingState>) {
  const { t } = useTranslation();
  const { closeModal } = usePerpsNav();
  const { updateMarginModeLeverage } = useTerminalPerpsOrders();
  const [mode, setMode] = useState(effectiveMarginMode);
  if (!market) return <>Waiting for market data</>;
  const locked = Number(position?.szi || 0) !== 0 || !!market.onlyIsolated;
  return (
    <ActionPanel
      disabled={locked || mode === effectiveMarginMode}
      error={
        locked
          ? t(
              market.onlyIsolated
                ? 'page.perpsPro.marginMode.onlyIsolatedSupported'
                : 'page.perpsPro.marginMode.cannotChange'
            )
          : ''
      }
      submit={() =>
        updateMarginModeLeverage({
          coin: market.name,
          isCross: mode === 'cross',
          leverage,
        })
      }
      done={closeModal}
      success={t('page.perps.toast.marginModeUpdated', {
        mode: mode === 'cross' ? 'Cross' : 'Isolated',
      })}
    >
      <Row label={<Pair coin={market.name} market={market} />}>{leverage}x</Row>
      {(['cross', 'isolated'] as const).map((item) => (
        <button
          key={item}
          disabled={locked}
          aria-pressed={mode === item}
          className={cn(
            card,
            'text-left',
            mode === item
              ? 'border-term-brand-default bg-term-brand-1'
              : 'hover:border-term-brand-4'
          )}
          onClick={() => setMode(item)}
        >
          <span className="font-bold">
            {item === 'cross' ? 'Cross' : 'Isolated'}
          </span>
          <span className="text-term-caption-2 text-term-text-body">
            {t('page.perpsPro.marginMode.' + item + 'Description')}
          </span>
        </button>
      ))}
    </ActionPanel>
  );
}
