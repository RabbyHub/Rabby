import fs from 'fs';
import path from 'path';
import React from 'react';

// Jest's config transforms `.svg` files into their file name and has no rule
// for plain `.css`, so mounting a page that imports either fails: a named
// `ReactComponent` import is undefined and a `.css` file does not parse. This
// walks the source import graph from the given entry files and stubs every
// such import with jest.doMock before the page is required, so the stubs follow
// whatever files the page imports after a rewrite.

const ROOT = path.resolve(__dirname, '../../..');
const SRC = path.join(ROOT, 'src');
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];
const ALIASES: Array<[RegExp, string]> = [
  [/^@\/(.*)$/, path.join(SRC, '$1')],
  [/^ui\/(.*)$/, path.join(SRC, 'ui', '$1')],
  [/^background\/(.*)$/, path.join(SRC, 'background', '$1')],
  [/^consts\/(.*)$/, path.join(SRC, 'constant', '$1')],
  [/^consts$/, path.join(SRC, 'constant')],
  [/^utils\/(.*)$/, path.join(SRC, 'utils', '$1')],
  [/^utils$/, path.join(SRC, 'utils')],
  [/^assets$/, path.join(SRC, 'ui', 'assets')],
];
const IMPORT_PATTERN = /(?:import|export)\s[^'";]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g;

const resolveFile = (candidate: string): string | undefined => {
  if (/\.(css|svg)$/.test(candidate)) {
    return fs.existsSync(candidate) ? candidate : undefined;
  }
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  for (const extension of EXTENSIONS) {
    if (fs.existsSync(candidate + extension)) {
      return candidate + extension;
    }
  }
  for (const extension of EXTENSIONS) {
    const index = path.join(candidate, `index${extension}`);
    if (fs.existsSync(index)) {
      return index;
    }
  }
  return undefined;
};

const resolveSpecifier = (from: string, specifier: string) => {
  if (specifier.startsWith('.')) {
    return resolveFile(path.resolve(path.dirname(from), specifier));
  }
  for (const [pattern, target] of ALIASES) {
    if (pattern.test(specifier)) {
      return resolveFile(specifier.replace(pattern, target));
    }
  }
  return undefined;
};

let cached: { css: string[]; svg: string[] } | undefined;

export const collectAssetImports = (entries: string[]) => {
  if (cached) {
    return cached;
  }
  const css = new Set<string>();
  const svg = new Set<string>();
  const seen = new Set<string>();
  const queue = entries.map((entry) => path.join(SRC, entry));

  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(IMPORT_PATTERN)) {
      const specifier = match[1] || match[2] || match[3];
      const resolved = specifier && resolveSpecifier(file, specifier);
      if (!resolved || !resolved.startsWith(SRC)) {
        continue;
      }
      if (resolved.endsWith('.svg')) {
        svg.add(resolved);
      } else if (resolved.endsWith('.css')) {
        if (!resolved.endsWith('.module.css')) {
          css.add(resolved);
        }
      } else if (/\.(tsx?|jsx?)$/.test(resolved)) {
        queue.push(resolved);
      }
    }
  }

  cached = { css: Array.from(css), svg: Array.from(svg) };
  return cached;
};

export const stubAssetImports = (entries: string[]) => {
  const { css, svg } = collectAssetImports(entries);
  css.forEach((file) => jest.doMock(file, () => ({})));
  svg.forEach((file) =>
    jest.doMock(file, () => {
      const name = path.basename(file);
      const ReactComponent = (props: { className?: string }) =>
        React.createElement('svg', {
          'data-icon': name,
          className: props.className,
        });
      return { __esModule: true, default: name, ReactComponent };
    })
  );
};
