import { readdirSync, readFileSync } from 'fs';
import path from 'path';

const projectRoot = path.resolve(__dirname, '../..');
const uiRoot = path.join(projectRoot, 'src', 'ui');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { LAYER_ORDER } = require('../../build/postcss-cascade-layer');

// Layers are ordered by first declaration, so a page whose first `@layer`
// statement omits a layer puts that layer above all the others.
const files = [
  ...readdirSync(uiRoot)
    .filter((name) => name.endsWith('.html'))
    .map((name) => path.join('src', 'ui', name)),
  path.join('src', 'ui', 'style', 'tailwind.css'),
];

const orderStatements = (file: string) =>
  readFileSync(path.join(projectRoot, file), 'utf8').match(
    /@layer properties,[^;{]*;/g
  ) ?? [];

test('the layer order is declared somewhere besides the plugin', () => {
  expect(files.flatMap(orderStatements).length).toBeGreaterThan(0);
});

test.each(files.filter((file) => orderStatements(file).length))(
  '%s declares the same layer order as build/postcss-cascade-layer.js',
  (file) => {
    for (const statement of orderStatements(file)) {
      expect(statement).toBe(`@layer ${LAYER_ORDER};`);
    }
  }
);
