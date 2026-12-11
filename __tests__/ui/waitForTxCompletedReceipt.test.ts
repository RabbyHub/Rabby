import eventBus from '@/eventBus';
import { EVENTS } from '@/constant';
import { waitForTxCompleted } from '@/ui/utils/transaction';
import { completeLocalTxOnReceipt } from '@/ui/utils/completeLocalTxOnReceipt';

const hash = '0xhash';
const chainServerId = 'base';

const createWallet = (receipt: Record<string, unknown>) => {
  const order: string[] = [];
  const wallet = {
    getRpcTxReceipt: jest.fn(() => Promise.resolve(receipt)),
    completeTxByReceipt: jest.fn(async () => {
      order.push('completeTxByReceipt');
      return undefined;
    }),
  };
  return { wallet: wallet as any, order };
};

const pendingReceipt = { hash, code: -1, status: 0, gas_used: 0 };

describe('waitForTxCompleted onReceipt', () => {
  afterEach(() => {
    delete (eventBus.events as Record<string, unknown>)[EVENTS.TX_COMPLETED];
  });

  it('completes local history from the RPC receipt before resolving', async () => {
    const { wallet, order } = createWallet({
      hash,
      code: 0,
      status: 1,
      gas_used: 21000,
    });

    await waitForTxCompleted({
      wallet,
      hash,
      chainServerId,
      onReceipt: completeLocalTxOnReceipt({
        wallet,
        address: '0xUser',
        chainId: 8453,
      }),
    }).then(() => order.push('resolved'));

    expect(wallet.completeTxByReceipt).toHaveBeenCalledWith({
      address: '0xUser',
      chainId: 8453,
      hash,
      success: true,
      gasUsed: 21000,
    });
    expect(order).toEqual(['completeTxByReceipt', 'resolved']);
    expect(eventBus.events[EVENTS.TX_COMPLETED]).toEqual([]);
  });

  it('completes local history as failed before rejecting a reverted tx', async () => {
    const { wallet, order } = createWallet({
      hash,
      code: 0,
      status: 0,
      gas_used: 50000,
    });

    await expect(
      waitForTxCompleted({
        wallet,
        hash,
        chainServerId,
        onReceipt: async (receipt) => {
          order.push(`onReceipt:${receipt.success}`);
        },
      }).catch((e) => {
        order.push('rejected');
        throw e;
      })
    ).rejects.toThrow('tx failed');
    expect(order).toEqual(['onReceipt:false', 'rejected']);
  });

  it('runs onReceipt once for the TX_COMPLETED event when RPC has no receipt yet', async () => {
    const { wallet } = createWallet(pendingReceipt);
    const onReceipt = jest.fn();

    const promise = waitForTxCompleted({
      wallet,
      hash,
      chainServerId,
      onReceipt,
    });
    await Promise.resolve();

    eventBus.emit(EVENTS.TX_COMPLETED, { hash: '0xother', status: '0x1' });
    eventBus.emit(EVENTS.TX_COMPLETED, { hash, status: '0x1', gasUsed: 30000 });
    eventBus.emit(EVENTS.TX_COMPLETED, { hash, status: '0x1', gasUsed: 30000 });

    await expect(promise).resolves.toBe(true);
    expect(onReceipt).toHaveBeenCalledTimes(1);
    expect(onReceipt).toHaveBeenCalledWith({
      hash,
      success: true,
      gasUsed: 30000,
    });
  });

  it('still resolves when onReceipt throws', async () => {
    const { wallet } = createWallet({
      hash,
      code: 0,
      status: 1,
      gas_used: 21000,
    });
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      waitForTxCompleted({
        wallet,
        hash,
        chainServerId,
        onReceipt: () => {
          throw new Error('boom');
        },
      })
    ).resolves.toBe(true);
    error.mockRestore();
  });
});
