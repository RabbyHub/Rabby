/**
 * The anti-phishing mark: a phrase, a shape and a color that Rabby keeps in
 * the extension's storage and shows on its own pages. A website cannot read
 * that storage, so a page that imitates Rabby cannot show the user's mark.
 *
 * Shape and color are indexes into the lists the UI draws from.
 */
export type AntiPhishingMark = {
  /** Optional: an empty phrase shows the shape alone. */
  phrase: string;
  shape: number;
  tone: number;
};

export const ANTI_PHISHING_MARK_PHRASE_MAX_LENGTH = 12;
export const ANTI_PHISHING_MARK_SHAPE_COUNT = 6;
export const ANTI_PHISHING_MARK_TONE_COUNT = 6;

const isIndexBelow = (value: unknown, count: number) =>
  Number.isInteger(value) &&
  (value as number) >= 0 &&
  (value as number) < count;

export const isValidAntiPhishingMark = (
  mark: unknown
): mark is AntiPhishingMark => {
  if (!mark || typeof mark !== 'object') return false;
  const { phrase, shape, tone } = mark as Record<string, unknown>;
  return (
    typeof phrase === 'string' &&
    phrase === phrase.trim() &&
    phrase.length <= ANTI_PHISHING_MARK_PHRASE_MAX_LENGTH &&
    isIndexBelow(shape, ANTI_PHISHING_MARK_SHAPE_COUNT) &&
    isIndexBelow(tone, ANTI_PHISHING_MARK_TONE_COUNT)
  );
};

// At most 6 and 5 letters, so any pair fits the 12-character limit.
const ADJECTIVES = [
  'Amber',
  'Bright',
  'Calm',
  'Clever',
  'Cosmic',
  'Crisp',
  'Dusky',
  'Gentle',
  'Golden',
  'Lucky',
  'Mellow',
  'Misty',
  'Nimble',
  'Pearly',
  'Quiet',
  'Rosy',
  'Silver',
  'Sleepy',
  'Snowy',
  'Sunny',
  'Swift',
  'Velvet',
  'Witty',
  'Zesty',
];
const ANIMALS = [
  'Bison',
  'Crane',
  'Dingo',
  'Finch',
  'Gecko',
  'Hare',
  'Heron',
  'Ibis',
  'Koala',
  'Llama',
  'Lynx',
  'Mole',
  'Moose',
  'Newt',
  'Otter',
  'Owl',
  'Panda',
  'Quail',
  'Robin',
  'Seal',
  'Sloth',
  'Tapir',
  'Wren',
  'Yak',
];

const randomIndex = (count: number) => {
  // 2^32 is rarely a multiple of `count`, so `value % count` alone would pick
  // the first indexes slightly more often. Values from that uneven top end
  // are drawn again.
  const limit = 2 ** 32 - (2 ** 32 % count);
  for (;;) {
    const value = crypto.getRandomValues(new Uint32Array(1))[0];
    if (value < limit) return value % count;
  }
};

/** A new mark, so that no two wallets start with the same one. */
export const createRandomAntiPhishingMark = (): AntiPhishingMark => ({
  phrase: `${ADJECTIVES[randomIndex(ADJECTIVES.length)]} ${
    ANIMALS[randomIndex(ANIMALS.length)]
  }`,
  shape: randomIndex(ANTI_PHISHING_MARK_SHAPE_COUNT),
  tone: randomIndex(ANTI_PHISHING_MARK_TONE_COUNT),
});
