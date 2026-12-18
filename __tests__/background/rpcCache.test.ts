import rpcCache from '@/background/utils/rpcCache';

jest.mock('@/utils/chain', () => ({}));

describe('RPC cache expiration', () => {
  const address = '0xabc';
  const request = { method: 'eth_call', chainId: 'eth', params: [] };

  beforeEach(() => {
    jest.useFakeTimers();
    // Keep the key stable so a block change cannot look like expiration.
    rpcCache.latestBlockNumber.eth = '123';
  });

  afterEach(() => {
    rpcCache.state.clear();
    delete rpcCache.latestBlockNumber.eth;
    jest.useRealTimers();
  });

  it('removes a first write at its deadline without a second write', () => {
    rpcCache.set(address, { ...request, result: '0x01' }, 1000);

    jest.advanceTimersByTime(999);
    expect(rpcCache.get(address, request)).toBe('0x01');
    jest.advanceTimersByTime(1);
    expect(rpcCache.has(address, request)).toBe(false);
  });

  it('keeps a replacement until its own deadline', () => {
    rpcCache.set(address, { ...request, result: '0x01' }, 1000);
    jest.advanceTimersByTime(500);
    rpcCache.set(address, { ...request, result: '0x02' }, 1000);

    jest.advanceTimersByTime(500);
    expect(rpcCache.get(address, request)).toBe('0x02');
    jest.advanceTimersByTime(500);
    expect(rpcCache.has(address, request)).toBe(false);
  });
});
