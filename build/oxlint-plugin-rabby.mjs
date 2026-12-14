/**
 * Rules oxlint has no native version of, loaded through `jsPlugins` in
 * .oxlintrc.json.
 *
 * rabby/no-restricted-syntax  ESLint's no-restricted-syntax: the options are
 *                             { selector, message } objects, and oxlint
 *                             matches the selectors as ESLint does.
 * rabby/no-unused-imports     reports imports that are never used, as
 *                             eslint-plugin-unused-imports did. Oxlint's
 *                             no-unused-vars also reports unused locals,
 *                             which ESLint did not check here. --fix removes
 *                             them.
 */

const noRestrictedSyntax = {
  meta: {
    type: 'problem',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          message: { type: 'string' },
        },
        required: ['selector'],
        additionalProperties: false,
      },
    },
  },
  create(context) {
    const visitors = {};
    for (const { selector, message } of context.options) {
      visitors[selector] = (node) =>
        context.report({
          node,
          message: message ?? `Using '${selector}' is not allowed.`,
        });
    }
    return visitors;
  },
};

const isUnused = (context, specifier) =>
  context.sourceCode
    .getDeclaredVariables(specifier)
    .every((variable) => variable.references.length === 0);

// The import statement rewritten with only the specifiers in `kept`, or null
// when nothing is kept.
const rewriteImport = (sourceCode, node, kept) => {
  if (kept.length === 0) return null;
  const text = (specifier) => sourceCode.getText(specifier);
  const defaultOrNamespace = kept
    .filter((specifier) => specifier.type !== 'ImportSpecifier')
    .map(text);
  const named = kept
    .filter((specifier) => specifier.type === 'ImportSpecifier')
    .map(text);
  const clauses = [
    ...defaultOrNamespace,
    ...(named.length ? [`{ ${named.join(', ')} }`] : []),
  ];
  const typeKeyword = node.importKind === 'type' ? 'type ' : '';
  // keeps the source, any import attributes and the semicolon as written
  const rest = sourceCode.text.slice(node.source.range[0], node.range[1]);
  return `import ${typeKeyword}${clauses.join(', ')} from ${rest}`;
};

const noUnusedImports = {
  meta: { type: 'problem', fixable: 'code', schema: [] },
  create(context) {
    const { sourceCode } = context;
    const statements = [];

    const fixStatement = (fixer, { node, kept }) => {
      const replacement = rewriteImport(sourceCode, node, kept);
      if (replacement !== null) return fixer.replaceText(node, replacement);
      // drop the statement with its line break
      const end = node.range[1];
      const lineBreak = sourceCode.text.slice(end).match(/^\r?\n/);
      return fixer.removeRange([
        node.range[0],
        end + (lineBreak ? lineBreak[0].length : 0),
      ]);
    };

    return {
      ImportDeclaration(node) {
        const unused = node.specifiers.filter((specifier) =>
          isUnused(context, specifier)
        );
        if (unused.length === 0) return;
        const kept = node.specifiers.filter(
          (specifier) => !unused.includes(specifier)
        );
        statements.push({ node, unused, kept });
      },
      // One fix edits every statement. Separate fixes for adjacent import
      // lines touch, and oxlint applies only one of two touching fixes.
      'Program:exit'() {
        const fix = (fixer) =>
          statements.map((statement) => fixStatement(fixer, statement));
        statements
          .flatMap(({ unused }) => unused)
          .forEach((specifier, index) =>
            context.report({
              node: specifier.local,
              message: `'${specifier.local.name}' is defined but never used.`,
              ...(index === 0 && { fix }),
            })
          );
      },
    };
  },
};

export default {
  meta: { name: 'rabby' },
  rules: {
    'no-restricted-syntax': noRestrictedSyntax,
    'no-unused-imports': noUnusedImports,
  },
};
