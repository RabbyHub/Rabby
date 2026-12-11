#!/usr/bin/env node
/**
 * Moves JSX props off the antd APIs that antd 6 removed or deprecated, using
 * the type checker to decide. A prop is rewritten only when the element's
 * resolved props type no longer has it, or declares it `@deprecated` in
 * antd's own types, so a component's own `visible` or `message` prop is left
 * alone. Object literals typed as antd props (`Modal.info({...})`) get the
 * same moves for their deprecated keys; untyped ones are not touched. Anything
 * it cannot rewrite safely is listed for review.
 *
 *   node scripts/codemod-antd-v6.js [--dry]
 */
const path = require('path');
const fs = require('fs');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const dry = process.argv.includes('--dry');
const configPath = ts.findConfigFile(root, ts.sys.fileExists, 'tsconfig.json');
const { config } = ts.readConfigFile(configPath, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config, ts.sys, root);
const program = ts.createProgram(parsed.fileNames, parsed.options);
const checker = program.getTypeChecker();

// old prop -> new prop; a dotted target is a key inside an object prop. The
// deprecated ones mirror the tables antd 6 warns from at runtime.
const MOVES = {
  visible: 'open',
  onVisibleChange: 'onOpenChange',
  afterVisibleChange: 'afterOpenChange',
  destroyOnClose: 'destroyOnHidden',
  destroyTooltipOnHide: 'destroyOnHidden',
  destroyInactiveTabPane: 'destroyOnHidden',
  onAfterChange: 'onChangeComplete',
  message: 'title',
  suffixIcon: 'suffix',
  arrowPointAtCenter: 'arrow.pointAtCenter',
  tooltipVisible: 'tooltip.open',
  tipFormatter: 'tooltip.formatter',
  bodyStyle: 'styles.body',
  maskStyle: 'styles.mask',
  headerStyle: 'styles.header',
  contentWrapperStyle: 'styles.wrapper',
  drawerStyle: 'styles.section',
  overlayStyle: 'styles.root',
  overlayInnerStyle: 'styles.container',
  overlayClassName: 'classNames.root',
  wrapperClassName: 'classNames.root',
  maskClosable: 'mask.closable',
  focusTriggerAfterClose: 'focusable.focusTriggerAfterClose',
  autoFocusButton: 'focusable.autoFocusButton',
};
const SPECIAL = new Set(['overlay', 'height', 'width', 'bordered']);
const WATCHED = new Set([...Object.keys(MOVES), ...SPECIAL]);
// Names common enough that an untyped element using them says nothing.
const GENERIC = new Set(['height', 'width', 'message', 'bordered']);
// Drawer sizes along its placement: `size` is the width for left/right and
// the height for top/bottom, and antd ignores the other dimension.
const DEFAULT_PLACEMENT = { Drawer: 'right', Popup: 'bottom' };

const LIB_DECL = /[\\/]node_modules[\\/](antd|@rc-component)[\\/]/;
const members = (type) => (type.isUnion() ? type.types : [type]);
const propsOf = (type, name) =>
  members(type)
    .map((t) => checker.getPropertyOfType(t, name))
    .filter(Boolean);
const hasProp = (type, name) => !!type && propsOf(type, name).length > 0;
const isLib = (sym) =>
  (sym.declarations || []).every((d) =>
    LIB_DECL.test(d.getSourceFile().fileName)
  );
const isLibDeprecated = (type, name) =>
  propsOf(type, name).some(
    (p) => isLib(p) && p.getJsDocTags().some((t) => t.name === 'deprecated')
  );
// antd 6's ModalProps still inherits `visible` from @rc-component/dialog's
// types, but Modal overwrites it with `open` at runtime.
const isStaleLibProp = (type, name) =>
  MOVES[name] === 'open' &&
  hasProp(type, 'open') &&
  propsOf(type, name).every(isLib);
const shouldMove = (type, name) =>
  !hasProp(type, name) ||
  isStaleLibProp(type, name) ||
  isLibDeprecated(type, name);

const edits = new Map();
const review = [];
const notes = [];
const addEdit = (sf, start, end, text) => {
  if (!edits.has(sf.fileName)) edits.set(sf.fileName, []);
  edits.get(sf.fileName).push({ start, end, text });
};
const where = (sf, node) =>
  `${path.relative(root, sf.fileName)}:${
    sf.getLineAndCharacterOfPosition(node.getStart()).line + 1
  }`;
const valueOf = (sf, a) =>
  !a.initializer
    ? 'true'
    : ts.isJsxExpression(a.initializer)
    ? a.initializer.expression.getText(sf)
    : a.initializer.getText(sf);
const literalOf = (a) =>
  a.initializer &&
  ts.isJsxExpression(a.initializer) &&
  a.initializer.expression &&
  ts.isObjectLiteralExpression(a.initializer.expression)
    ? a.initializer.expression
    : undefined;
const stringOf = (a) => {
  const init = a && a.initializer;
  if (!init) return undefined;
  if (ts.isStringLiteral(init)) return init.text;
  if (
    ts.isJsxExpression(init) &&
    init.expression &&
    ts.isStringLiteralLike(init.expression)
  )
    return init.expression.text;
  return undefined;
};
const remove = (sf, a) => {
  if (ts.getLeadingCommentRanges(sf.text, a.getFullStart()))
    review.push(`${where(sf, a)}  comment above a removed prop`);
  addEdit(sf, a.getStart(sf), a.getEnd(), '');
};

// Drops a property and the comma after it.
const removeProperty = (sf, p) => {
  const rest = sf.text.slice(p.getEnd());
  const comma = rest.match(/^\s*,/);
  addEdit(sf, p.getStart(sf), p.getEnd() + (comma ? comma[0].length : 0), '');
};

function rewriteLiteral(sf, node) {
  const props = node.properties.filter(
    (p) =>
      (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
      ts.isIdentifier(p.name)
  );
  const byName = new Map(props.map((p) => [p.name.text, p]));
  const watched = props.filter((p) => MOVES[p.name.text]);
  if (!watched.length) return;
  const type = checker.getContextualType(node);
  if (!type || type.flags & ts.TypeFlags.Any) return;
  const flag = (p, why) =>
    review.push(`${where(sf, p)}  { ${p.name.text} } ${why}`);
  const nested = {};
  for (const p of watched) {
    const name = p.name.text;
    if (!isLibDeprecated(type, name)) continue;
    const value = ts.isShorthandPropertyAssignment(p)
      ? name
      : p.initializer.getText(sf);
    const [target, key] = MOVES[name].split('.');
    if (!hasProp(type, target)) {
      flag(p, `has no ${target} on its type`);
    } else if (!key) {
      if (byName.has(target)) flag(p, `already sets ${target}`);
      else addEdit(sf, p.getStart(sf), p.getEnd(), `${target}: ${value}`);
    } else {
      (nested[target] = nested[target] || []).push({ p, key, value });
    }
  }
  for (const [target, entries] of Object.entries(nested)) {
    const body = entries.map(({ key, value }) => `${key}: ${value}`).join(', ');
    const existing = byName.get(target);
    if (!existing) {
      entries.forEach(({ p }, i) =>
        i === 0
          ? addEdit(sf, p.getStart(sf), p.getEnd(), `${target}: { ${body} }`)
          : removeProperty(sf, p)
      );
      continue;
    }
    const literal =
      ts.isPropertyAssignment(existing) &&
      ts.isObjectLiteralExpression(existing.initializer)
        ? existing.initializer
        : undefined;
    if (!literal) {
      entries.forEach(({ p }) => flag(p, `${target} is not an object literal`));
      continue;
    }
    const taken = new Set(
      literal.properties.filter((q) => q.name).map((q) => q.name.getText(sf))
    );
    const clash = entries.find(({ key }) => taken.has(key));
    if (clash) {
      flag(clash.p, `clashes with ${target}.${clash.key}`);
      continue;
    }
    const inner = sf.text
      .slice(literal.getStart(sf) + 1, literal.getEnd() - 1)
      .trim()
      .replace(/,$/, '');
    addEdit(
      sf,
      literal.getStart(sf),
      literal.getEnd(),
      `{ ${inner ? `${inner}, ` : ''}${body} }`
    );
    entries.forEach(({ p }) => removeProperty(sf, p));
  }
}

function rewriteElement(sf, node) {
  const tag = node.parent.tagName.getText(sf);
  const attrs = node.properties.filter(ts.isJsxAttribute);
  const byName = new Map(attrs.map((a) => [a.name.getText(sf), a]));
  const watched = attrs.filter((a) => WATCHED.has(a.name.getText(sf)));
  if (!watched.length) return;
  const propsType = checker.getContextualType(node);
  if (!propsType || propsType.flags & ts.TypeFlags.Any) {
    watched
      .filter((a) => !GENERIC.has(a.name.getText(sf)))
      .forEach((a) =>
        review.push(
          `${where(sf, a)}  <${tag} ${a.name.getText(sf)}> props are untyped`
        )
      );
    return;
  }
  const flag = (a, why) =>
    review.push(`${where(sf, a)}  <${tag} ${a.name.getText(sf)}> ${why}`);
  const nested = {};
  for (const a of watched) {
    const name = a.name.getText(sf);
    if (!shouldMove(propsType, name)) continue;
    const value = valueOf(sf, a);

    if (name === 'overlay') {
      if (hasProp(propsType, 'popupRender')) {
        // Dropdown wraps popupRender's result like it wrapped overlay.
        addEdit(sf, a.getStart(sf), a.getEnd(), `popupRender={() => ${value}}`);
      } else if (/Tooltip/.test(tag) && hasProp(propsType, 'title')) {
        addEdit(sf, a.name.getStart(sf), a.name.getEnd(), 'title');
      } else flag(a, 'needs a manual rewrite');
      continue;
    }

    if (name === 'height' || name === 'width') {
      const placementAttr = byName.get('placement');
      const placement = placementAttr
        ? stringOf(placementAttr)
        : node.properties.some(ts.isJsxSpreadAttribute)
        ? undefined
        : DEFAULT_PLACEMENT[tag];
      if (!placement) {
        flag(a, 'placement is not known statically');
      } else if ((name === 'width') !== /^(left|right)$/.test(placement)) {
        notes.push(
          `${where(
            sf,
            a
          )}  <${tag} ${name}> dropped: antd ignores it at placement ${placement}`
        );
        remove(sf, a);
      } else if (byName.has('size')) {
        flag(a, 'already sets size');
      } else {
        addEdit(sf, a.name.getStart(sf), a.name.getEnd(), 'size');
      }
      continue;
    }

    if (name === 'bordered') {
      if (byName.has('variant') || !hasProp(propsType, 'variant')) {
        flag(a, 'cannot move to variant');
      } else if (value === 'true') {
        remove(sf, a);
      } else if (value === 'false') {
        addEdit(sf, a.getStart(sf), a.getEnd(), 'variant="borderless"');
      } else {
        addEdit(
          sf,
          a.getStart(sf),
          a.getEnd(),
          `variant={${value} ? 'outlined' : 'borderless'}`
        );
      }
      continue;
    }

    const [target, key] = MOVES[name].split('.');
    if (!hasProp(propsType, target)) {
      flag(a, `has no ${target} on its props type`);
    } else if (!key) {
      if (byName.has(target)) flag(a, `already sets ${target}`);
      else addEdit(sf, a.name.getStart(sf), a.name.getEnd(), target);
    } else {
      (nested[target] = nested[target] || []).push({ a, key, value });
    }
  }

  for (const [target, entries] of Object.entries(nested)) {
    const body = entries.map(({ key, value }) => `${key}: ${value}`).join(', ');
    const existing = byName.get(target);
    if (!existing) {
      entries.forEach(({ a }, i) =>
        i === 0
          ? addEdit(sf, a.getStart(sf), a.getEnd(), `${target}={{ ${body} }}`)
          : remove(sf, a)
      );
      continue;
    }
    const literal = literalOf(existing);
    if (literal) {
      const taken = new Set(
        literal.properties.filter((p) => p.name).map((p) => p.name.getText(sf))
      );
      const clash = entries.find(({ key }) => taken.has(key));
      if (clash) {
        flag(clash.a, `clashes with ${target}.${clash.key}`);
        continue;
      }
      const inner = sf.text
        .slice(literal.getStart(sf) + 1, literal.getEnd() - 1)
        .trim()
        .replace(/,$/, '');
      addEdit(
        sf,
        literal.getStart(sf),
        literal.getEnd(),
        `{ ${inner ? `${inner}, ` : ''}${body} }`
      );
      entries.forEach(({ a }) => remove(sf, a));
      continue;
    }
    const existingType =
      existing.initializer && ts.isJsxExpression(existing.initializer)
        ? checker.getTypeAtLocation(existing.initializer.expression)
        : undefined;
    if (
      target === 'mask' &&
      (!existing.initializer ||
        (existingType && existingType.flags & ts.TypeFlags.BooleanLike))
    ) {
      addEdit(
        sf,
        existing.getStart(sf),
        existing.getEnd(),
        `mask={{ enabled: ${valueOf(sf, existing)}, ${body} }}`
      );
      entries.forEach(({ a }) => remove(sf, a));
      continue;
    }
    entries.forEach(({ a }) => flag(a, `${target} is not an object literal`));
  }
}

for (const sf of program.getSourceFiles()) {
  if (!sf.fileName.startsWith(path.join(root, 'src')) || sf.isDeclarationFile)
    continue;
  const visit = (node) => {
    if (ts.isJsxAttributes(node)) rewriteElement(sf, node);
    if (ts.isObjectLiteralExpression(node)) rewriteLiteral(sf, node);
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

let count = 0;
for (const [file, list] of edits) {
  let text = fs.readFileSync(file, 'utf8');
  list
    .sort((x, y) => y.start - x.start)
    .forEach(({ start, end, text: t }) => {
      text = text.slice(0, start) + t + text.slice(end);
      count += 1;
    });
  if (!dry) fs.writeFileSync(file, text);
  console.log(path.relative(root, file));
}
console.error(
  `\n${count} edits in ${edits.size} files${dry ? ' (dry run)' : ''}`
);
if (notes.length) console.error(`\nNotes:\n${notes.join('\n')}`);
if (review.length) console.error(`\nNeeds review:\n${review.join('\n')}`);
