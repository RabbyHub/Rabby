import { wordlist } from '@scure/bip39/wordlists/english';

const SEED_WORDS = new Set(wordlist);
/** The shortest seed phrase. */
const MIN_SEED_PHRASE_LENGTH = 12;
/**
 * 64 hex digits standing alone and without `0x`, as wallets export a private
 * key. With `0x` it is left alone: a transaction hash looks the same, and
 * the team is sent those all the time.
 */
const BARE_PRIVATE_KEY = /(?<![0-9a-fx])[0-9a-f]{64}(?![0-9a-f])/i;

/**
 * Whether the text seems to hold a seed phrase or a private key. The
 * conversation refuses to send such a message: the team needs neither, and
 * a sent message cannot be taken back. A guess that errs towards letting
 * ordinary text through, on top of the notice the conversation always shows.
 */
export const looksLikeSecret = (text: string) => {
  if (BARE_PRIVATE_KEY.test(text)) return true;
  let run = 0;
  // Numbering and punctuation between the words do not break a phrase.
  for (const word of text.toLowerCase().split(/[^a-z]+/)) {
    if (!word) continue;
    run = SEED_WORDS.has(word) ? run + 1 : 0;
    if (run >= MIN_SEED_PHRASE_LENGTH) return true;
  }
  return false;
};
