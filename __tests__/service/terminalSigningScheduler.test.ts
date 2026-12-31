import { preparePerpsDepositBatch } from '@/background/service/terminalSigning/perpsDepositBatch';
import {
  schedulerFor,
  SigningBusy,
} from '@/background/service/terminalSigning/scheduler';
it('excludes other calls across steps and rejects replays and stale releases', () => {
  const service = {};
  const s = schedulerFor(service);
  const batch = s.reserve(2);
  expect(() => s.enter(batch, 1)).toThrow();
  const done = s.enter(batch, 0);
  expect(() => schedulerFor(service).enter()).toThrow(SigningBusy);
  done();
  expect(() => s.enter()).toThrow(SigningBusy);
  expect(() => s.enter(batch, 0)).toThrow();
  const finish = s.enter(batch, 1);
  s.release(batch);
  done();
  expect(s.busy).toBe(true);
  finish();
  const next = s.reserve(1);
  s.release(batch);
  expect(() => s.enter(batch, 0)).toThrow();
  s.release(next);
  expect(s.busy).toBe(false);
});

it('reserves Perps as one FIFO job and stops after a boundary without replaying approval', async () => {
  const scheduler = schedulerFor({});
  let changed = false;
  const submit = jest.fn(async ({ batch, index }) => {
    const finish = scheduler.enter(batch, index);
    finish();
    expect(() => scheduler.enter()).toThrow(SigningBusy);
    changed = true;
    return 'approval-hash';
  });
  const job = preparePerpsDepositBatch(
    scheduler,
    { address: '0x123', type: 'Simple Key Pair', brandName: 'Private Key' },
    [{ chainId: 1 }, { chainId: 1 }],
    () => {
      if (changed) throw new Error('changed');
    },
    submit,
    async (_, __, txs) => ({
      txs,
      network: {
        supports1559: false,
        isBlocked: async () => false,
        requestETHRpc: async () => undefined,
      },
    })
  );
  expect(scheduler.busy).toBe(false);
  await expect(job()).rejects.toThrow('approval-hash');
  expect(submit).toHaveBeenCalledTimes(1);
  expect(scheduler.busy).toBe(false);
});
