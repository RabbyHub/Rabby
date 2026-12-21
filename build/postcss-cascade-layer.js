/**
 * Moves antd's stylesheets into `@layer antd` and every other stylesheet
 * except Tailwind's own into `@layer legacy`.
 *
 * Tailwind's utilities live in a later layer, so they win over antd and the
 * project's CSS without `important: true`. `antd` sits below `legacy`,
 * so a project override of an antd internal wins whatever the specificity of
 * antd's own selector; inside `legacy` the project's styles cascade as
 * before (specificity, then source order).
 *
 * Every wrapped file also repeats the full layer order, so the order holds
 * whichever <style> tag the browser sees first.
 */
// `properties` is the layer Tailwind v4 declares first for its @property fallbacks.
const LAYER_ORDER = 'properties, theme, base, antd, legacy, components, utilities';
const TAILWIND_ENTRY = /[\\/]src[\\/]ui[\\/]style[\\/]tailwind\.css$/;
const ANTD_CSS = /[\\/]node_modules[\\/]antd[\\/]dist[\\/][^\\/]+\.css$/;

const staysAtTopLevel = (node) =>
  (node.type === 'atrule' &&
    (node.name === 'charset' ||
      node.name === 'import' ||
      (node.name === 'layer' && !node.nodes) ||
      // already wrapped (the plugin may run twice on one file)
      (node.name === 'layer' && (node.params === 'legacy' || node.params === 'antd')))) ||
  // ICSS blocks must stay top-level for css-loader
  (node.type === 'rule' && /^:(export|import)\b/.test(node.selector));

const plugin = () => ({
  postcssPlugin: 'rabby-cascade-layer',
  OnceExit(root, { AtRule }) {
    const file = (root.source && root.source.input && root.source.input.file) || '';
    if (TAILWIND_ENTRY.test(file)) return;

    const moved = [];
    root.each((node) => {
      if (!staysAtTopLevel(node)) moved.push(node);
    });
    if (!moved.some((node) => node.type !== 'comment')) return;

    const layer = new AtRule({ name: 'layer', params: ANTD_CSS.test(file) ? 'antd' : 'legacy' });
    moved.forEach((node) => layer.append(node));
    root.append(layer);

    if (root.nodes.some((n) => n.type === 'atrule' && n.name === 'layer' && n.params === LAYER_ORDER)) {
      return;
    }
    const order = new AtRule({ name: 'layer', params: LAYER_ORDER });
    const charset = root.nodes.find((n) => n.type === 'atrule' && n.name === 'charset');
    if (charset) charset.after(order);
    else root.prepend(order);
  },
});
plugin.postcss = true;
plugin.LAYER_ORDER = LAYER_ORDER;

module.exports = plugin;
