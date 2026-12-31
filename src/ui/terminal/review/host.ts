/** The host of an origin, or the origin itself when it is no address. */
export const hostOf = (origin: string) => {
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin;
  }
};
