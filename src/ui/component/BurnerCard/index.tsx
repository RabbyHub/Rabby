import React, { useState } from 'react';
import { Button, Input } from 'antd';
import { useTranslation } from 'react-i18next';
import {
  BURNER_MAX_PIN_ATTEMPTS,
  BurnerCardInfo,
} from '@/utils/burner/burnerCard';
import type { BurnerGatewaySession } from '@/ui/utils/burner/gatewaySession';

/** Gateway QR code and connection state. */
export const BurnerPairing = ({
  session,
  onRestart,
}: {
  session: BurnerGatewaySession;
  onRestart(): void;
}) => {
  const { t } = useTranslation();

  if (session.status === 'closed') {
    return (
      <div className="flex flex-col items-center gap-12 text-center">
        <div className="text-r-neutral-body text-13">
          {session.error || t('component.BurnerCard.disconnected')}
        </div>
        <Button type="primary" onClick={onRestart}>
          {t('component.BurnerCard.newQr')}
        </Button>
      </div>
    );
  }

  if (session.status === 'connected') {
    return (
      <div className="text-r-green-default text-13 text-center">
        {t('component.BurnerCard.connected')}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-12 text-center">
      {session.qrCode ? (
        <img
          src={session.qrCode}
          alt=""
          className="w-[200px] h-[200px] bg-white rounded-[8px]"
        />
      ) : (
        <div className="w-[200px] h-[200px] rounded-[8px] bg-r-neutral-card2" />
      )}
      <div className="text-r-neutral-body text-13 leading-[18px] max-w-[300px]">
        {t('component.BurnerCard.scanQr')}
      </div>
    </div>
  );
};

/** Card address, slot and the failed PIN attempts the card reports. */
export const BurnerCardSummary = ({ card }: { card: BurnerCardInfo }) => {
  const { t } = useTranslation();
  return (
    <div className="w-full rounded-[8px] bg-r-neutral-card2 p-12 text-13 leading-[18px] text-r-neutral-body">
      <div className="text-r-neutral-title1 font-medium break-all">
        {card.address}
      </div>
      <div>{t('component.BurnerCard.slot', { keyNo: card.keyNo })}</div>
      <div
        className={
          card.failedAttempts ? 'text-r-red-default' : 'text-r-neutral-body'
        }
      >
        {card.failedAttempts === undefined
          ? t('component.BurnerCard.attemptsUnknown')
          : t('component.BurnerCard.attempts', {
              used: card.failedAttempts,
              max: BURNER_MAX_PIN_ATTEMPTS,
            })}
      </div>
    </div>
  );
};

/**
 * PIN field. The PIN is handed to `onSubmit` once and cleared from state at
 * once; the button stays disabled while a command is out. `BurnerPinGuard`
 * is what stops a second command.
 */
export const BurnerPinForm = ({
  busy,
  submitText,
  onSubmit,
}: {
  busy: boolean;
  submitText: string;
  onSubmit(pin: string): void;
}) => {
  const { t } = useTranslation();
  const [pin, setPin] = useState('');

  const submit = () => {
    if (busy || !pin) return;
    setPin('');
    onSubmit(pin);
  };

  return (
    <form
      className="w-full flex flex-col gap-12"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Input.Password
        value={pin}
        onChange={(e) => setPin(e.target.value)}
        placeholder={t('component.BurnerCard.pinPlaceholder')}
        autoComplete="off"
        inputMode="numeric"
        disabled={busy}
        autoFocus
      />
      <div className="text-r-neutral-foot text-12 leading-[16px]">
        {t('component.BurnerCard.pinWarning', { max: BURNER_MAX_PIN_ATTEMPTS })}
      </div>
      <Button
        type="primary"
        htmlType="submit"
        size="large"
        block
        loading={busy}
        disabled={busy || !pin}
      >
        {submitText}
      </Button>
    </form>
  );
};
