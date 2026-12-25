type LastTradeListener = (payload: { coin: string; price: string }) => void;

const latestByCoin = new Map<string, string>();
const listeners = new Set<LastTradeListener>();

export function publishLastTradePrice(coin: string, price: string) {
  if (!coin || !price) return;
  latestByCoin.set(coin, price);
  listeners.forEach((fn) => fn({ coin, price }));
}

export function getLastTradePrice(coin: string): string | undefined {
  return latestByCoin.get(coin);
}

export function subscribeLastTradePrice(listener: LastTradeListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
