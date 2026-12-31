import type { Candle } from '@rabby-wallet/hyperliquid-sdk';
import { getTerminalPerpsSDK } from '../../sdk';

export const intervals: Record<string, string> = {
  '1': '1m',
  '5': '5m',
  '15': '15m',
  '30': '30m',
  '60': '1h',
  '240': '4h',
  '480': '8h',
  '1D': '1d',
  '1W': '1w',
};
export const resolutions = Object.keys(intervals);
const dayMs = 86400000;
const lookback: Record<string, number> = {
  '1m': 1,
  '5m': 1,
  '15m': 7,
  '30m': 7,
  '1h': 30,
  '4h': 120,
  '8h': 240,
  '1d': 360,
};
const monday = (time: number) =>
  Math.floor((time + 3 * dayMs) / (7 * dayMs)) * 7 * dayMs - 3 * dayMs;
const toBar = (c: Candle) => ({
  time: Number(c.t),
  open: Number(c.o),
  high: Number(c.h),
  low: Number(c.l),
  close: Number(c.c),
  volume: Number(c.v || 0),
});
type Bar = ReturnType<typeof toBar>;

export function isCandleForChannel(
  candle: { s?: string; i?: string },
  channel: { symbol: string; subscribeInterval: string }
): boolean {
  if (candle.s && candle.s !== channel.symbol) return false;
  if (candle.i && candle.i !== channel.subscribeInterval) return false;
  return true;
}

export function weeklyBars(days: Bar[]) {
  const weeks = new Map<number, Bar>();
  for (const bar of days.slice().sort((a, b) => a.time - b.time)) {
    const time = monday(bar.time);
    const week = weeks.get(time);
    if (!week) weeks.set(time, { ...bar, time });
    else {
      week.high = Math.max(week.high, bar.high);
      week.low = Math.min(week.low, bar.low);
      week.close = bar.close;
      week.volume += bar.volume;
    }
  }
  return Array.from(weeks.values());
}

// TradingView can overlap daily and weekly subscribers, and paginate while
// a live candle is arriving. Keep one SDK channel per physical interval and
// filter every frame by both `s` (symbol) and `i` (interval) to prevent
// cross-interval / cross-symbol bleed.
export function candleFeed(
  coin: string,
  emit: (uid: string, bar: Bar) => void
) {
  const sdk = getTerminalPerpsSDK();
  const channels = new Map<
    string,
    {
      listeners: Map<string, boolean>;
      active: boolean;
      unsubscribe: () => void;
    }
  >();
  const currentDays = new Map<number, Bar>();
  let disposed = false;

  function remember(day: Bar) {
    const start = monday(day.time);
    for (const time of currentDays.keys()) {
      if (time >= start + 7 * dayMs) return;
      if (time < start) currentDays.delete(time);
    }
    if (day.volume >= (currentDays.get(day.time)?.volume ?? 0))
      currentDays.set(day.time, day);
  }

  async function history(
    interval: string,
    range?: { from?: number; to?: number }
  ) {
    const weekly = interval === '1w';
    const end = range?.to ? range.to * 1000 : Date.now();
    const start = range?.from
      ? range.from * 1000
      : weekly
      ? 0
      : end - lookback[interval] * dayMs;
    const rows = await sdk.info.candleSnapshot(
      coin,
      weekly ? '1d' : interval,
      weekly ? Math.max(0, monday(start)) : start,
      end
    );
    if (disposed) return;
    const daily = rows.map(toBar);
    if (weekly)
      daily
        .filter((d) => monday(d.time) === monday(Date.now()))
        .forEach(remember);
    const bars = weekly ? weeklyBars(daily) : daily;
    return { bars, noData: !bars.length };
  }

  function remove(uid: string, keep?: string) {
    for (const [interval, channel] of channels) {
      if (interval === keep || !channel.listeners.delete(uid)) continue;
      if (!channel.listeners.size) {
        channel.active = false;
        channels.delete(interval);
        channel.unsubscribe();
      }
    }
  }

  function subscribe(uid: string, interval: string) {
    const physical = interval === '1w' ? '1d' : interval;
    let channel = channels.get(physical);
    if (!channel) {
      const listeners = new Map<string, boolean>();
      const entry = {
        listeners,
        active: true,
        unsubscribe: () => undefined as void,
      };
      const sub = sdk.ws.subscribeToCandles(coin, physical, (candle) => {
        if (
          disposed ||
          !entry.active ||
          !entry.listeners.size ||
          !isCandleForChannel(candle, {
            symbol: coin,
            subscribeInterval: physical,
          })
        ) {
          return;
        }
        const bar = toBar(candle);
        if (physical === '1d') remember(bar);
        for (const [id, weekly] of Array.from(entry.listeners.entries())) {
          if (!entry.active) break;
          if (!weekly) emit(id, bar);
          else if (currentDays.has(bar.time))
            emit(id, weeklyBars(Array.from(currentDays.values()))[0]);
        }
      });
      entry.unsubscribe = () => sub.unsubscribe();
      channels.set(physical, entry);
      channel = entry;
    }
    // Transactional: open the destination channel BEFORE releasing the old one.
    remove(uid, physical);
    channel.listeners.set(uid, interval === '1w');
  }

  return {
    history,
    subscribe,
    remove,
    dispose() {
      disposed = true;
      channels.forEach((c) => {
        c.active = false;
        c.unsubscribe();
      });
      channels.clear();
    },
  };
}
