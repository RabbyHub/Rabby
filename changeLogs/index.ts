const notes = require.context('./', true, /\.md$/);

export const getChangelog = (version: string, locale: string): string => {
  const key = [`./${locale}/${version}.md`, `./${version}.md`].find((k) =>
    notes.keys().includes(k)
  );
  return key ? (notes(key) as { default: string }).default : '';
};
