import React, { useEffect, useState } from 'react';
import { Button } from 'antd';
import { useHistory } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { v4 as uuidv4 } from 'uuid';
import { KEYRING_CLASS } from 'consts';
import { isSameAddress, useWallet } from 'ui/utils';
import { obj2query } from '@/ui/utils/url';
import { safeJSONParse } from '@/utils';
import { useNewUserGuideStore } from '@/ui/views/NewUserImport/hooks/useNewUserGuideStore';
import {
  BurnerCardInfo,
  buildOwnershipMessage,
  readCard,
  signWithPin,
} from '@/utils/burner/burnerCard';
import {
  burnerPinGuard,
  useBurnerGateway,
} from '@/ui/utils/burner/gatewaySession';
import { getBurnerErrorMessage } from '@/ui/utils/burner/getBurnerErrorMessage';
import { BurnerCardSummary, BurnerPairing, BurnerPinForm } from '.';

/**
 * Adds a card: read its address (no PIN), then sign a message with the PIN to
 * prove the user holds it.
 */
export const BurnerImportFlow = ({
  isNewUser,
  onDuplicate,
}: {
  isNewUser?: boolean;
  onDuplicate?(address: string): void;
}) => {
  const { t } = useTranslation();
  const history = useHistory();
  const wallet = useWallet();
  const { store } = useNewUserGuideStore();
  const { session, status, restart } = useBurnerGateway();
  const [card, setCard] = useState<BurnerCardInfo>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // a phone that dropped off may come back with another card
  useEffect(() => setCard(undefined), [session, session.phoneEpoch]);

  // leaving the page abandons whatever is still on the phone
  useEffect(() => () => session.abort(), [session]);

  const handleRead = async () => {
    setBusy(true);
    setError('');
    try {
      const info = await readCard(session);
      // tell before the user spends a PIN on a card that is already here
      const isDuplicate =
        !isNewUser &&
        (await wallet.getAccounts()).some(
          (account) =>
            account.type === KEYRING_CLASS.HARDWARE.BURNER &&
            isSameAddress(account.address, info.address)
        );
      if (isDuplicate) {
        onDuplicate?.(info.address);
        return;
      }
      setCard(info);
    } catch (e) {
      setError(getBurnerErrorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  const handleSign = async (pin: string) => {
    if (!card) return;
    setBusy(true);
    setError('');
    try {
      const message = buildOwnershipMessage({
        address: card.address,
        keyNo: card.keyNo,
        nonce: uuidv4(),
        issuedAt: new Date().toISOString(),
      });
      const signature = await signWithPin({
        guard: burnerPinGuard,
        transport: session,
        requestId: uuidv4(),
        keyNo: card.keyNo,
        text: message,
        pin,
        expectedAddress: card.address,
      });
      // the vault is only created once the card has signed
      if (isNewUser && !(await wallet.isBooted())) {
        if (!store.password) throw new Error('empty password');
        await wallet.boot(store.password);
      }
      const accounts = await wallet.importBurnerCard({
        publicKey: card.publicKey,
        keyNo: card.keyNo,
        message,
        signature,
      });
      if (isNewUser) {
        history.replace({
          pathname: '/new-user/success',
          search: obj2query({ brand: KEYRING_CLASS.HARDWARE.BURNER }),
        });
        return;
      }
      history.replace({
        pathname: '/import/success',
        state: {
          accounts,
          editing: true,
          title: t('page.newAddress.burner.added'),
          importedAccount: true,
        },
      });
    } catch (e) {
      // after any failure the card must be read again (and its counter shown)
      // before the PIN can be sent once more
      setCard(undefined);
      if (e?.kind === 'unknown-outcome') session.close();
      if (e?.message?.includes?.('DuplicateAccountError')) {
        onDuplicate?.(safeJSONParse(e.message)?.address);
      } else {
        setError(getBurnerErrorMessage(e, t));
      }
      setBusy(false);
    }
  };

  return (
    <div className="w-full flex flex-col items-center gap-20">
      <BurnerPairing session={session} onRestart={restart} />

      {status === 'connected' && !card && (
        <>
          <div className="text-r-neutral-body text-13 text-center">
            {t('page.newAddress.burner.readTip')}
          </div>
          <Button
            type="primary"
            size="large"
            block
            loading={busy}
            onClick={handleRead}
          >
            {t('page.newAddress.burner.read')}
          </Button>
        </>
      )}

      {status === 'connected' && card && (
        <>
          <BurnerCardSummary card={card} />
          <div className="text-r-neutral-body text-13 text-center">
            {t('page.newAddress.burner.signTip')}
          </div>
          <BurnerPinForm
            busy={busy}
            submitText={t('page.newAddress.burner.sign')}
            onSubmit={handleSign}
          />
        </>
      )}

      {error && (
        <div className="w-full text-r-red-default text-13 leading-[18px] break-words">
          {error}
        </div>
      )}
    </div>
  );
};
