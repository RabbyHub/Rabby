// The real service index and i18n pull in fetch-time side effects.
jest.mock('@/background/service/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

import { strict as assert } from 'assert';
import { BunkerService } from '@/background/service/bunker';

const SEALED = /page\.bunker\.refused/;
const A = '0xAbC0000000000000000000000000000000000001';
const B = '0xdef0000000000000000000000000000000000002';

const setup = async (saved?: any) => {
  const disk: any = { bunker: saved };
  const ctl = { fail: false, disk };
  const storage = {
    get: async (k: string) => disk[k],
    set: async (k: string, v: any) => {
      await new Promise((r) => setTimeout(r, 1));
      if (ctl.fail) throw new Error('disk full');
      disk[k] = JSON.parse(JSON.stringify(v));
    },
  };
  const service = new BunkerService(storage);
  await service.init();
  return { service, ctl, storage };
};

test('mode on: an unrecorded address is refused and stays unrecorded', async () => {
  const { service } = await setup();
  await service.setEnabled(true);
  await assert.rejects(service.beforeSign(A), SEALED);
  assert.equal(service.reasonFor(A), undefined);
});

test('mode on: an exposed address signs, whatever the letter case', async () => {
  const { service } = await setup();
  await service.markExposed(A, 'nonce');
  await service.setEnabled(true);
  await service.beforeSign(A.toLowerCase());
  await service.beforeSign(A);
});

test('mode off: the attempt is stored before beforeSign returns', async () => {
  const { service, ctl } = await setup();
  await service.beforeSign(A);
  assert.equal(ctl.disk.bunker.seen[A.toLowerCase()].reason, 'attempted');
});

test('a cancelled signature does not unseal the address', async () => {
  const { service } = await setup();
  await service.beforeSign(A); // then the user cancels on the device
  await service.setEnabled(true);
  await assert.rejects(service.beforeSign(A), SEALED);
  await service.markExposed(A, 'retired');
  await service.beforeSign(A);
});

test('mode off: a failed write still signs and is saved by the next write', async () => {
  const { service, ctl } = await setup();
  ctl.fail = true;
  await service.beforeSign(A);
  ctl.fail = false;
  await service.beforeSign(B);
  assert.ok(ctl.disk.bunker.seen[A.toLowerCase()]);
});

test('switching on saves earlier failed records, or fails', async () => {
  const { service, ctl } = await setup();
  ctl.fail = true;
  await service.beforeSign(A);
  await assert.rejects(service.setEnabled(true), /disk full/);
  assert.equal(service.isEnabled(), false);
  ctl.fail = false;
  await service.setEnabled(true);
  assert.ok(ctl.disk.bunker.seen[A.toLowerCase()]);
});

test('mode on: a retire that cannot be saved leaves the address sealed', async () => {
  const { service, ctl } = await setup();
  await service.setEnabled(true);
  ctl.fail = true;
  await assert.rejects(service.markExposed(A, 'retired'), /disk full/);
  await assert.rejects(service.beforeSign(A), SEALED);
});

test('record never loaded: nothing signs', async () => {
  const { storage } = await setup();
  await assert.rejects(new BunkerService(storage).beforeSign(A), /not loaded/);
});

test('concurrent writes both survive, and survive a restart', async () => {
  const { service, storage } = await setup();
  await Promise.all([service.markExposed(A, 'nonce'), service.beforeSign(B)]);
  const restarted = new BunkerService(storage);
  await restarted.init();
  assert.equal(restarted.reasonFor(A), 'nonce');
  assert.equal(restarted.reasonFor(B), 'attempted');
});

test('a signature requested after the switch is refused, even behind a slow write', async () => {
  const { service } = await setup();
  const slow = service.markExposed(B, 'nonce');
  const switching = service.setEnabled(true);
  const signing = service.beforeSign(A);
  await assert.rejects(signing, SEALED);
  await Promise.all([slow, switching]);
});

test('a signature already waiting when the mode switches on is recorded first', async () => {
  const { service, ctl } = await setup();
  const slow = service.markExposed(B, 'nonce');
  const signing = service.beforeSign(A);
  const switching = service.setEnabled(true);
  await Promise.all([slow, signing, switching]);
  assert.ok(ctl.disk.bunker.seen[A.toLowerCase()]);
  await assert.rejects(service.beforeSign(A), SEALED);
});

test('entries are never cleared, and the first firm reason is kept', async () => {
  const { service } = await setup();
  await service.markExposed(A, 'nonce');
  await service.markExposed(A, 'retired');
  await service.setEnabled(true);
  await service.setEnabled(false);
  assert.equal(service.reasonFor(A), 'nonce');
});

test('a damaged record is not read as "mode off": nothing signs', async () => {
  const error = jest
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  for (const saved of [{ enabled: 'yes' }, { seen: null }, 'text']) {
    const { service } = await setup(saved);
    assert.throws(() => service.isEnabled(), /not loaded/);
    await assert.rejects(service.beforeSign(A), /not loaded/);
  }
  error.mockRestore();
});

test('a record saved before a field existed still loads', async () => {
  const { service } = await setup({ enabled: true });
  await assert.rejects(service.beforeSign(A), SEALED);
});

test('a signature this wallet produced counts as exposed afterwards', async () => {
  const { service, ctl } = await setup();
  await service.beforeSign(A);
  assert.equal(service.reasonFor(A), 'attempted');
  await service.afterSign(A);
  assert.equal(service.reasonFor(A), 'signed');
  assert.equal(ctl.disk.bunker.seen[A.toLowerCase()].reason, 'signed');
  await service.setEnabled(true);
  assert.equal(service.isSealed(A), false);
  await service.beforeSign(A);
});

test('a firm reason is not replaced by "signed"', async () => {
  const { service } = await setup();
  await service.markExposed(A, 'retired');
  await service.afterSign(A);
  assert.equal(service.reasonFor(A), 'retired');
});

test('a signature that cannot be saved is still remembered', async () => {
  const error = jest
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  const { service, ctl } = await setup();
  ctl.fail = true;
  await service.afterSign(A);
  assert.equal(service.reasonFor(A), 'signed');
  error.mockRestore();
});

test('isSealed says what beforeSign would do', async () => {
  const { service } = await setup();
  assert.equal(service.isSealed(A), false);
  await service.beforeSign(B);
  await service.setEnabled(true);
  assert.equal(service.isSealed(A), true);
  assert.equal(service.isSealed(B), true);
  await service.markExposed(B, 'nonce');
  assert.equal(service.isSealed(B), false);
});

test('the refusal carries a tag the UI can recognise', async () => {
  const { service } = await setup();
  await service.setEnabled(true);
  await assert.rejects(service.beforeSign(A), (e: any) => {
    assert.equal(e.data?.bunker, 'sealed');
    return true;
  });
});

test('a damaged record can be replaced, and comes back with the mode on', async () => {
  const error = jest
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  const { service, ctl } = await setup({ enabled: 'yes' });
  assert.equal(service.isLoaded(), false);
  await service.reset();
  assert.equal(service.isLoaded(), true);
  assert.equal(service.isEnabled(), true);
  assert.equal(service.isSealed(A), true);
  assert.deepEqual(ctl.disk.bunker, {
    enabled: true,
    seen: {},
    checked: {},
  });
  error.mockRestore();
});

test('reset never replaces a record that loaded', async () => {
  const { service } = await setup();
  await service.markExposed(A, 'retired');
  await assert.rejects(service.reset(), /readable/);
  assert.equal(service.reasonFor(A), 'retired');
});

test('a check that found nothing is kept, and never unseals', async () => {
  const { service, ctl } = await setup();
  await service.setEnabled(true);
  await service.markChecked(A, 60, 2);
  assert.deepEqual(
    { networks: 60, failed: 2 },
    {
      networks: service.checkedFor(A.toLowerCase())?.networks,
      failed: ctl.disk.bunker.checked[A.toLowerCase()].failed,
    }
  );
  assert.equal(service.isSealed(A), true);
  await assert.rejects(service.beforeSign(A), SEALED);
});

test('a check result that cannot be saved does not fail the check', async () => {
  const { service, ctl } = await setup();
  ctl.fail = true;
  await service.markChecked(A, 60, 0);
  assert.equal(service.checkedFor(A)?.networks, 60);
});

test('a record saved before check results existed still loads', async () => {
  const { service } = await setup({
    enabled: true,
    seen: { [A.toLowerCase()]: { at: 1, reason: 'nonce' } },
  });
  assert.equal(service.isSealed(A), false);
  assert.equal(service.checkedFor(A), undefined);
});
