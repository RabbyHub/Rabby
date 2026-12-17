const notes = require.context('./', true, /\.md$/);

export const getChangelog = (version: string, locale: string): string => {
  const file = `${version.replace(/\./g, '')}.md`;
  const key = [`./${locale}/${file}`, `./${file}`].find((k) =>
    notes.keys().includes(k)
  );
  return key ? (notes(key) as { default: string }).default : '';
};
