#!/usr/bin/env node
/**
 * Lists every use of an antd API that antd's own type definitions mark
 * `@deprecated`, using TypeScript's deprecation suggestions (code 6385/6387),
 * plus the sub-components antd deprecates only at runtime (`Tabs.TabPane`).
 *
 *   node scripts/find-antd-deprecations.js [--json]
 *
 * Exits 1 when any use is found, so it can gate an antd upgrade.
 */
const path = require('path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const configPath = ts.findConfigFile(root, ts.sys.fileExists, 'tsconfig.json');
const { config } = ts.readConfigFile(configPath, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config, ts.sys, root);

const ANTD_DECL = /[\\/]node_modules[\\/](antd|@ant-design|@rc-component)[\\/]/;
const DEPRECATED_CODES = new Set([6385, 6387]);

// Every file, not only those importing antd: wrappers typed with antd's props
// pass deprecated props through from callers that never import antd.
const files = parsed.fileNames.filter(
  (f) => /[\\/]src[\\/]/.test(f) && /\.tsx?$/.test(f)
);

const versions = new Map(parsed.fileNames.map((f) => [f, '0']));
const service = ts.createLanguageService(
  {
    getScriptFileNames: () => parsed.fileNames,
    getScriptVersion: (f) => versions.get(f) || '0',
    getScriptSnapshot: (f) =>
      ts.sys.fileExists(f)
        ? ts.ScriptSnapshot.fromString(ts.sys.readFile(f))
        : undefined,
    getCurrentDirectory: () => root,
    getCompilationSettings: () => parsed.options,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  },
  ts.createDocumentRegistry()
);

const findings = [];
for (const file of files) {
  for (const d of service.getSuggestionDiagnostics(file)) {
    if (!DEPRECATED_CODES.has(d.code)) continue;
    const defs =
      service.getDefinitionAtPosition(file, d.start + d.length - 1) || [];
    if (!defs.some((def) => ANTD_DECL.test(def.fileName))) continue;
    const sf = d.file;
    const { line } = sf.getLineAndCharacterOfPosition(d.start);
    findings.push({
      file: path.relative(root, file),
      line: line + 1,
      api: sf.text.slice(d.start, d.start + d.length),
      message: ts.flattenDiagnosticMessageText(d.messageText, ' '),
    });
  }
}

// TypeScript reports neither the deprecated keys of an object literal
// (`Modal.info({ maskClosable })`) nor those of a JSX spread
// (`<Popup {...props}>`), and lets a spread pass keys the element no longer
// has. Check those keys against the props they feed: deprecated there, or one
// antd 6 removed. Optional keys of a spread are only declared, not set, as in
// a wrapper's `...rest`; its callers are checked where they set them.
// removed prop -> the antd prop that replaced it, which marks an antd element
const REMOVED = {
  visible: 'open',
  onVisibleChange: 'onOpenChange',
  afterVisibleChange: 'afterOpenChange',
};
// antd 6 warns about these sub-components only at runtime; its type
// definitions do not mark them, so TypeScript reports nothing.
// component -> sub-component -> what replaced it
const RUNTIME_DEPRECATED_STATICS = {
  Tabs: { TabPane: 'items' },
  Dropdown: { Button: 'Space.Compact with Dropdown and Button' },
  Mentions: { Option: 'options' },
};
const checker = service.getProgram().getTypeChecker();
const members = (type) => (type.isUnion() ? type.types : [type]);
const isLibSymbol = (sym) =>
  (sym.declarations || []).every((d) =>
    ANTD_DECL.test(d.getSourceFile().fileName)
  );
const isDeprecated = (sym) =>
  isLibSymbol(sym) && sym.getJsDocTags().some((t) => t.name === 'deprecated');
// The antd export an identifier was imported as, e.g. `Tabs` for
// `import { Tabs as AntTabs } from 'antd'`; undefined for anything else.
const antdExportName = (node) => {
  const sym = checker.getSymbolAtLocation(node);
  const spec = sym && sym.declarations && sym.declarations[0];
  if (!spec || !ts.isImportSpecifier(spec)) return undefined;
  if (!isLibSymbol(checker.getAliasedSymbol(sym))) return undefined;
  return (spec.propertyName || spec.name).text;
};
const deprecatedStatic = (objectNode, name) => {
  const statics = RUNTIME_DEPRECATED_STATICS[antdExportName(objectNode)];
  return statics && statics[name];
};
for (const file of files) {
  const sf = service.getProgram().getSourceFile(file);
  const report = (node, api, message) =>
    findings.push({
      file: path.relative(root, file),
      line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      api,
      message,
    });
  const visit = (node) => {
    // `Tabs.TabPane`, as an expression or a JSX opening tag
    if (
      ts.isPropertyAccessExpression(node) &&
      !ts.isJsxClosingElement(node.parent) &&
      deprecatedStatic(node.expression, node.name.text)
    )
      report(
        node,
        node.getText(),
        `deprecated, use ${deprecatedStatic(node.expression, node.name.text)}`
      );
    // `const { TabPane } = Tabs`
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isObjectBindingPattern(node.name)
    ) {
      for (const el of node.name.elements) {
        const name = (el.propertyName || el.name).getText();
        const next = deprecatedStatic(node.initializer, name);
        if (next)
          report(
            el,
            `${node.initializer.getText()}.${name}`,
            `deprecated, use ${next}`
          );
      }
    }
    if (ts.isObjectLiteralExpression(node)) {
      const type = checker.getContextualType(node);
      if (type && !(type.flags & ts.TypeFlags.Any)) {
        for (const p of node.properties) {
          if (!p.name || !ts.isIdentifier(p.name)) continue;
          const targets = members(type)
            .map((t) => checker.getPropertyOfType(t, p.name.text))
            .filter(Boolean);
          if (targets.length && targets.every(isDeprecated))
            report(p, p.name.text, 'deprecated');
        }
      }
    }
    if (ts.isJsxSpreadAttribute(node)) {
      const propsType = checker.getContextualType(node.parent);
      const spreadType = checker.getTypeAtLocation(node.expression);
      const typed = (t) => t && !(t.flags & ts.TypeFlags.Any);
      if (typed(propsType) && typed(spreadType)) {
        for (const prop of checker.getPropertiesOfType(spreadType)) {
          if (prop.flags & ts.SymbolFlags.Optional) continue;
          const targets = members(propsType)
            .map((t) => checker.getPropertyOfType(t, prop.name))
            .filter(Boolean);
          const removed =
            !targets.length &&
            !!REMOVED[prop.name] &&
            members(propsType).some((t) => {
              const next = checker.getPropertyOfType(t, REMOVED[prop.name]);
              return next && isLibSymbol(next);
            });
          if (!removed && !(targets.length && targets.every(isDeprecated)))
            continue;
          report(node, `...${prop.name}`, removed ? 'removed' : 'deprecated');
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(findings, null, 2));
} else {
  for (const f of findings) console.log(`${f.file}:${f.line}  ${f.api}`);
  const byApi = {};
  for (const f of findings) byApi[f.api] = (byApi[f.api] || 0) + 1;
  console.log(
    `\n${findings.length} deprecated antd API uses in ${files.length} files`
  );
  for (const [api, n] of Object.entries(byApi).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${n}\t${api}`);
  }
}
process.exit(findings.length ? 1 : 0);
