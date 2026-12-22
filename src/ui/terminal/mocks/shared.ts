/** A stand-in's text. It is no part of the product's translations. */
export type Text = { en: string; zh: string };

export const isZh = (language: string) => /^zh/i.test(language);

export const say = (text: Text, language: string) =>
  isZh(language) ? text.zh : text.en;

/** Answers after a while, as a service would. */
export const later = <T>(
  answer: () => T,
  delay: number,
  signal?: AbortSignal
) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(answer()), delay);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    });
  });
