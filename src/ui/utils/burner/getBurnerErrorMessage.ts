import type { TFunction } from 'i18next';
import {
  BURNER_MAX_PIN_ATTEMPTS,
  BurnerCardError,
  BurnerErrorKind,
} from '@/utils/burner/burnerCard';

const KEYS: Record<Exclude<BurnerErrorKind, 'other'>, string> = {
  'wrong-pin': 'wrongPin',
  locked: 'locked',
  'wrong-card': 'wrongCard',
  'bad-signature': 'badSignature',
  'unknown-outcome': 'unknownOutcome',
  'tap-failed': 'tapFailed',
  'not-connected': 'notConnected',
  'no-key': 'noKey',
  busy: 'busy',
};

/** Card errors are shown translated; anything else keeps its own message. */
export const getBurnerErrorMessage = (e: any, t: TFunction): string => {
  if (!(e instanceof BurnerCardError) || e.kind === 'other') {
    return e?.message || String(e);
  }
  return t(`component.BurnerCard.error.${KEYS[e.kind]}`, {
    max: BURNER_MAX_PIN_ATTEMPTS,
  });
};
