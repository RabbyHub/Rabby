import type { TxHistoryItemRow } from '@/db/schema/history';
import { isHiddenByScamFilter } from '@/utils/history';

const CONTACT = '0x1111111111111111111111111111111111111111';
const STRANGER = '0x2222222222222222222222222222222222222222';
const TRUSTED = new Set([CONTACT]);

const item = ({
  is_scam = false,
  is_small_tx = false,
  signer,
}: {
  is_scam?: boolean;
  is_small_tx?: boolean;
  signer?: string;
}) =>
  ({
    is_scam,
    is_small_tx,
    tx: signer ? { from_addr: signer } : null,
  } as Pick<TxHistoryItemRow, 'is_scam' | 'is_small_tx' | 'tx'>);

describe('isHiddenByScamFilter', () => {
  test('shows a regular tx', () => {
    expect(isHiddenByScamFilter(item({ signer: STRANGER }), TRUSTED)).toBe(
      false
    );
  });

  test('hides a small tx signed by an untrusted address', () => {
    expect(
      isHiddenByScamFilter(
        item({ is_small_tx: true, signer: STRANGER }),
        TRUSTED
      )
    ).toBe(true);
  });

  test('shows a small tx signed by a trusted address, in any case', () => {
    expect(
      isHiddenByScamFilter(
        item({ is_small_tx: true, signer: CONTACT.toUpperCase() }),
        TRUSTED
      )
    ).toBe(false);
  });

  test('still hides a scam tx signed by a trusted address', () => {
    expect(
      isHiddenByScamFilter(
        item({ is_scam: true, is_small_tx: true, signer: CONTACT }),
        TRUSTED
      )
    ).toBe(true);
  });

  test('hides a small tx with no signer', () => {
    expect(isHiddenByScamFilter(item({ is_small_tx: true }), TRUSTED)).toBe(
      true
    );
  });

  test('ignores a trusted address that only appears as the transfer sender', () => {
    // A token contract can emit a transfer from any address, so a receive
    // from a contact in a tx a stranger signed stays hidden.
    const spoofed = {
      ...item({ is_small_tx: true, signer: STRANGER }),
      receives: [{ amount: 0, from_addr: CONTACT, token_id: 'usdt' }],
    };

    expect(isHiddenByScamFilter(spoofed, TRUSTED)).toBe(true);
  });

  test('hides every small tx without a trusted set', () => {
    expect(
      isHiddenByScamFilter(item({ is_small_tx: true, signer: CONTACT }))
    ).toBe(true);
  });
});
