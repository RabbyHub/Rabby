#!/usr/bin/env node
/**
 * React 19's types require an argument for `useRef`. Rewrites every
 * `useRef<T>()` and `React.useRef<T>()` call that has no argument to
 * `useRef<T>(undefined)`, which keeps the React 18 type: a mutable ref whose
 * `current` is `T | undefined`. Calls in comments are left alone. Safe to
 * rerun.
 *
 *   node scripts/codemod-react-19.js [--dry]
 */
const path = require('path');
const fs = require('fs');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const dry = process.argv.includes('--dry');

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') yield* files(p);
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      yield p;
    }
  }
}

const isUseRef = (expr) =>
  (ts.isIdentifier(expr) && expr.text === 'useRef') ||
  (ts.isPropertyAccessExpression(expr) && expr.name.text === 'useRef');

let total = 0;
for (const dir of ['src', '__tests__']) {
  for (const file of files(path.join(root, dir))) {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('useRef')) continue;
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    const inserts = [];
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        isUseRef(node.expression) &&
        node.arguments.length === 0
      ) {
        inserts.push(node.arguments.pos);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (!inserts.length) continue;
    let out = text;
    for (const pos of inserts.sort((a, b) => b - a)) {
      out = `${out.slice(0, pos)}undefined${out.slice(pos)}`;
    }
    if (!dry) fs.writeFileSync(file, out);
    total += inserts.length;
    console.log(`${path.relative(root, file)}: ${inserts.length}`);
  }
}
console.log(`${dry ? 'would rewrite' : 'rewrote'} ${total} useRef call(s)`);
