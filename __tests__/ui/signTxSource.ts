import { readFileSync } from 'fs';
import { resolve } from 'path';
import ts from 'typescript';

export const SIGN_TX_FILE = 'ui/views/Approval/components/SignTx.tsx';

/**
 * Transpile named callbacks declared anywhere in a source file. A callback
 * wrapped in a hook call such as `useMemoizedFn(fn)` yields `fn` itself.
 */
export function readCallbacks(file: string, names: string[]) {
  const filename = resolve(__dirname, '../../src', file);
  const source = ts.createSourceFile(
    filename,
    readFileSync(filename, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const functions: Record<string, string> = {};
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const name = node.name.getText(source);
      if (names.includes(name)) {
        const value = ts.isCallExpression(node.initializer)
          ? node.initializer.arguments[0]
          : node.initializer;
        functions[name] = ts.transpileModule(`(${value.getText(source)})`, {
          compilerOptions: { target: ts.ScriptTarget.ES2020 },
        }).outputText;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  const missing = names.filter((name) => !functions[name]);
  if (missing.length) {
    throw new Error(`Cannot locate ${missing.join(', ')} in ${file}`);
  }
  return functions;
}

/**
 * Bind the page's real callbacks to a mutable scope object. Free identifiers
 * resolve against `scope` first, so a test can change component state between
 * calls; identifiers missing from `scope` fall back to globals. The callbacks
 * run in this realm, so their results compare with `toStrictEqual`.
 */
export function bindCallbacks<T extends Record<string, any>>(
  file: string,
  names: string[],
  scope: T
) {
  const callbacks = readCallbacks(file, names);
  for (const [name, code] of Object.entries(callbacks)) {
    // eslint-disable-next-line no-new-func
    (scope as Record<string, unknown>)[name] = new Function(
      'scope',
      `with (scope) { return ${code}; }`
    )(scope);
  }
  return scope;
}
