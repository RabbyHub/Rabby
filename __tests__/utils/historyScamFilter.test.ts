import type { TxHistoryItemRow } from '@/db/schema/history';
import { isHiddenByScamFilter } from '@/utils/history';

const CONTACT = '0x1111111111111111111111111111111111111111';
const STRANGER = '0x2222222222222222222222222222222222222222';
const TRUSTED = new Set([CONTACT]);

type Receive = TxHistoryItemRow['receives'][number];

const receive = ({
  amount = 0.01,
  price = 1,
  isCore = true,
  tokenId = 'usdt',
}: {
  amount?: number;
  price?: number;
  isCore?: boolean;
  tokenId?: string;
} = {}) =>
  (({
    amount,
    from_addr: CONTACT,
    token_id: tokenId,
    token: { id: tokenId, is_core: isCore, price },
  } as unknown) as Receive);

const item = ({
  is_scam = false,
  is_small_tx = false,
  signer,
  receives = [receive()],
}: {
  is_scam?: boolean;
  is_small_tx?: boolean;
  signer?: string;
  receives?: Receive[];
}) =>
  ({
    is_scam,
    is_small_tx,
    tx: signer ? { from_addr: signer } : null,
    receives,
  } as Pick<TxHistoryItemRow, 'is_scam' | 'is_small_tx' | 'tx' | 'receives'>);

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
    expect(
      isHiddenByScamFilter(
        item({ is_small_tx: true, signer: STRANGER }),
        TRUSTED
      )
    ).toBe(true);
  });

  test('hides every small tx without a trusted set', () => {
    expect(
      isHiddenByScamFilter(item({ is_small_tx: true, signer: CONTACT }))
    ).toBe(true);
  });

  test.each([
    ['nothing was received', []],
    ['the amount is 0', [receive({ amount: 0 })]],
    ['the token is not core or verified', [receive({ isCore: false })]],
    ['the token has no price', [receive({ price: 0 })]],
    ['only an NFT was received', [receive({ tokenId: 'a'.repeat(32) })]],
  ])(
    'hides a small tx from a trusted address when %s',
    (_, receives: Receive[]) => {
      expect(
        isHiddenByScamFilter(
          item({ is_small_tx: true, signer: CONTACT, receives }),
          TRUSTED
        )
      ).toBe(true);
    }
  );

  test('shows a trusted small tx when any receive has a value', () => {
    expect(
      isHiddenByScamFilter(
        item({
          is_small_tx: true,
          signer: CONTACT,
          receives: [receive({ isCore: false }), receive()],
        }),
        TRUSTED
      )
    ).toBe(false);
  });
});
