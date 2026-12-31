// Finds the questions a text being typed may be heading for. It runs on the
// page, over the questions the conversation already has: nothing typed
// leaves the page before the user sends it.

export type MatchableQuestion = { text: string; keywords?: string[] };

export type QuestionMatch<Q> = {
  question: Q;
  /** The parts of its text that were typed, to draw them stronger. */
  ranges: [number, number][];
};

// Scripts written without spaces between words. A run of them is matched by
// each pair of its characters, since nothing here can tell its words apart.
const UNSPACED_CHAR =
  '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u30fc]';
const WORD_CHAR = `(?:(?!${UNSPACED_CHAR})[\\p{L}\\p{N}])`;
const UNSPACED = new RegExp(UNSPACED_CHAR, 'u');
const RUNS = new RegExp(`${UNSPACED_CHAR}+|${WORD_CHAR}+`, 'gu');
/** The word being typed, once it is long enough to stand for a keyword. */
const LAST_WORD = new RegExp(`(${WORD_CHAR}{3,})$`, 'u');

const MIN_UNSPACED = 2;
const MIN_SPACED = 3;
/** Below this a question shares too little with the text. */
const MIN_SCORE = 3;

/**
 * Words most questions share, which say nothing of what one is about. A
 * language that has none here only gets more matches while a question begins.
 */
const COMMON = new Set(
  (
    'a an and are can did do does for how i if is it my of the this to what ' +
    'when why with ' +
    '为什么 为什 什么 怎么 怎样 如何 可以 这个 这笔 ' +
    '為什麼 為什 什麼 怎麼 怎樣 這個 這筆'
  ).split(' ')
);

const normalize = (text: string) => text.normalize('NFKC').toLowerCase();

const runsOf = (text: string) => text.match(RUNS) ?? [];

/**
 * Whether a text is enough to mean something: two characters of a script
 * without spaces, or three of another.
 */
export const canMatch = (input: string) => {
  let unspaced = 0;
  let spaced = 0;
  for (const run of runsOf(normalize(input))) {
    if (UNSPACED.test(run)) unspaced += run.length;
    else spaced += run.length;
  }
  return unspaced >= MIN_UNSPACED || spaced >= MIN_SPACED;
};

/**
 * Its words that tell something, and of a run without spaces the run and
 * each pair in it.
 */
const termsOf = (text: string) => {
  const terms = new Set<string>();
  for (const run of runsOf(text)) {
    if (run.length < 2) continue;
    terms.add(run);
    if (!UNSPACED.test(run)) continue;
    for (let i = 0; i + 2 <= run.length; i += 1) {
      terms.add(run.slice(i, i + 2));
    }
  }
  return [...terms].filter((term) => !COMMON.has(term));
};

/** Lower case that keeps every character at its place in the text. */
const lowerInPlace = (text: string) =>
  Array.from(text, (char) => {
    const lower = char.toLowerCase();
    return lower.length === char.length ? lower : char;
  }).join('');

/** Where the needles are in the text, joined where they meet. */
const rangesOf = (text: string, needles: string[]) => {
  const lower = lowerInPlace(text);
  const found: [number, number][] = [];
  for (const needle of needles) {
    if (!needle) continue;
    let from = lower.indexOf(needle);
    while (from >= 0) {
      found.push([from, from + needle.length]);
      from = lower.indexOf(needle, from + needle.length);
    }
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const [start, end] of found) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
};

/**
 * The questions the text may be heading for, the likeliest first. A question
 * counts for holding the text, for a keyword of its own that the text holds
 * or has begun, and for each word they share.
 */
export const matchQuestions = <Q extends MatchableQuestion>(
  input: string,
  questions: readonly Q[],
  limit = 3
): QuestionMatch<Q>[] => {
  if (!canMatch(input)) return [];
  const query = normalize(input).trim();
  const terms = termsOf(query);
  const lastWord = LAST_WORD.exec(query)?.[1];
  const scored: { question: Q; score: number; hits: string[] }[] = [];
  for (const question of questions) {
    const text = normalize(question.text);
    // Typed in full, it needs no completing.
    if (text === query) continue;
    let score = 0;
    const hits: string[] = [];
    // The beginning of many questions is not yet one of them.
    if (terms.length > 0 && text.includes(query)) {
      score += 6;
      hits.push(query);
    }
    for (const keyword of question.keywords ?? []) {
      const word = normalize(keyword).trim();
      if (word.length < 2) continue;
      if (query.includes(word)) {
        score += 4 + Math.min(word.length, 12) / 4;
        hits.push(word);
      } else if (lastWord && word.startsWith(lastWord)) {
        score += 2;
        hits.push(lastWord);
      }
    }
    for (const term of terms) {
      if (!text.includes(term)) continue;
      score += term.length > 2 ? 2 : 1;
      hits.push(term);
    }
    if (score >= MIN_SCORE) scored.push({ question, score, hits });
  }
  return scored
    .sort(
      (a, b) =>
        b.score - a.score || a.question.text.length - b.question.text.length
    )
    .slice(0, limit)
    .map(({ question, hits }) => ({
      question,
      ranges: rangesOf(question.text, [...new Set(hits)]),
    }));
};
