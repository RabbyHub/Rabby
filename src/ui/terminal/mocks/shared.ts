/** A stand-in's text. It is no part of the product's translations. */
export type Text = { en: string; zh: string };

export const isZh = (language: string) => /^zh/i.test(language);

export const say = (text: Text, language: string) =>
  isZh(language) ? text.zh : text.en;

/**
 * What a sign-in text (EIP-4361) says first: the website it is for. The text
 * may be hex, and may be cut off after that line.
 */
export const signInOf = (message: string) => {
  const hex = /^0x((?:[0-9a-f]{2})+)/i.exec(message)?.[1];
  const text = hex
    ? new TextDecoder().decode(
        Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16))
      )
    : message;
  return /^(?:[a-z][a-z0-9+.-]*:\/\/)?(\S+) wants you to sign in with your \S+ account:/i.exec(
    text
  )?.[1];
};

/** Answers after a while, as a service would. */
export const later = <T>(answer: () => T, delay: number) =>
  new Promise<T>((resolve) => {
    setTimeout(() => resolve(answer()), delay);
  });
