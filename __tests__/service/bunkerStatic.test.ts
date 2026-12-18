import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../../src');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

const sources = (dir: string): string[] =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const file = `${dir}/${e.name}`;
    if (e.isDirectory()) return sources(file);
    return /\.tsx?$/.test(e.name) ? [file] : [];
  });

describe('bunker mode has no side doors', () => {
  // Outside the keyring folder, signing goes through keyringService, or
  // through a wallet controller method (`this.`) that itself calls it.
  it('nothing signs except through keyringService', () => {
    const sideDoors = sources('background')
      .filter((file) => !file.startsWith('background/service/keyring/'))
      .filter((file) =>
        /(?<!keyringService|this)\??\.sign(Transaction|Message|PersonalMessage|TypedData|TypedMessage|Eip7702Authorization)\(/.test(
          read(file)
        )
      );
    expect(sideDoors).toEqual([]);
  });
});
