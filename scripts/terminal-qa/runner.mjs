import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const read = (f) => readFileSync(f, 'utf8');
const artifacts = resolve(here, 'artifacts');
export async function run({ entry, adapter, icons }, suite) {
  const fixture = resolve(here, entry);
  const executablePath = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => p && existsSync(p));
  if (!executablePath)
    throw Error('Set CHROME_PATH to a Chrome or Chromium executable');
  const css = resolve(root, 'src/ui/style/tailwind.css');
  const styles = await postcss([tailwind({ base: root })]).process(read(css), {
    from: css,
  });
  const result = await build({
    inject: [resolve(here, 'polyfills.js')],
    entryPoints: [fixture],
    bundle: true,
    write: false,
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
    alias: {
      stream: 'stream-browserify',
      '@': resolve(root, 'src'),
      ui: resolve(root, 'src/ui'),
    },
    plugins: [
      {
        name: 'offline-fixture',
        setup(b) {
          b.onResolve(
            {
              filter: /^(@\/(ui\/utils(\/(number|address))?|utils\/(chain|account|deposit-bridge)|constant)|react-i18next)$/,
            },
            () => ({ path: resolve(here, adapter) })
          );
          b.onResolve({ filter: /^ui\/assets\/terminal$/ }, () => ({
            path: 'icons',
            namespace: 'fixture',
          }));
          b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
            resolveDir: resolve(root, 'src/ui/assets/terminal'),
            contents: read(resolve(root, 'src/ui/assets/terminal/index.tsx'))
              .split('\n')
              .filter((l) => icons.test(l))
              .join('\n'),
          }));
          b.onLoad({ filter: /\.svg$/ }, ({ path }) => ({
            loader: 'jsx',
            contents:
              'import React from "react";export function ReactComponent(props){return (' +
              read(path).replace('<svg ', '<svg {...props} ') +
              ')}',
          }));
        },
      },
    ],
  });
  mkdirSync(artifacts, { recursive: true });
  const errors = [];
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const scenario = async (options = {}, width = 480, height = 590) => {
      const page = await browser.newPage({
        viewport: { width, height },
        offline: true,
        serviceWorkers: 'block',
      });
      page.setDefaultTimeout(3500);
      page.on('pageerror', (e) => errors.push(e));
      await page.setContent(
        '<html class="dark"><body><main id="root" class="grid h-full font-term" style="background:var(--term-bg-1);grid-template-rows:minmax(0,1fr)"></main></body></html>'
      );
      await page.addStyleTag({
        content:
          styles.css + read(resolve(root, 'src/ui/terminal/style/tokens.css')),
      });
      await page.evaluate(
        (data) => {
          window.fixture = data;
        },
        { chain: 'arb', calls: [], revision: 'dry-run', ...options }
      );
      await page.addScriptTag({ content: result.outputFiles[0].text });
      return page;
    };
    const capture = async (page, name) => {
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => a instanceof window.CSSTransition)
            .map((a) => a.finished)
        );
      });
      await page.screenshot({ path: resolve(artifacts, name + '.png') });
    };
    await suite(scenario, capture);
    if (errors.length)
      throw new AggregateError(errors, 'Uncaught browser errors');
  } finally {
    await browser.close();
  }
}
