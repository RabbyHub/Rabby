/**
 * Every webpack build of the extension comes from createConfig({ target, mode }).
 * webpack.config.js (yarn build:*, yarn dev) and build/dev-server.js
 * (yarn dev:hot) call it; package.json runs both through build/run.js.
 *
 * target: chrome-mv3 | firefox-mv2 | chrome-mv2, see build/targets.js
 * mode:
 *   dev        watch build with source maps. build/run.js type-checks beside
 *              it; lint and format stay out of webpack (yarn lint).
 *   hot        dev, served by build/dev-server.js with HMR for the ui pages.
 *              Returns two configs, [ui, other]: only the ui compiler gets
 *              the HMR client, so background and content scripts keep
 *              reloading the plain way.
 *   pro        release build: SWC minifier, Warden
 *   debug      production build that keeps DEBUG on: webpack's default
 *              minifier, Warden
 *   sourcemap  production build with hidden source maps, uploaded and then
 *              deleted by the Sentry plugin
 */
const child_process = require('child_process');
const path = require('path');

const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyPlugin = require('copy-webpack-plugin');
const MinimizerPlugin = require('minimizer-webpack-plugin');
const { WardenPlugin } = require('@rabby-wallet/warden-for-js');

const paths = require('./paths');
const { getTarget } = require('./targets');
const {
  resolveManifestFilename,
  resolveManifestVersion,
} = require('./manifest-utils');
const { createSentryWebpackPlugin } = require('./sentry');

const MODES = ['dev', 'hot', 'pro', 'debug', 'sourcemap'];

const ENTRIES = {
  // the MV3 service worker (_raw/sw.js) loads it with importScripts and
  // can't fetch async chunks later, so dynamic imports stay in background.js
  background: {
    import: paths.rootResolve('src/background/index.ts'),
    asyncChunks: false,
  },
  'content-script': paths.rootResolve('src/content-script/index.ts'),
  pageProvider: paths.rootResolve('src/content-script/page-provider.ts'),
  ui: paths.rootResolve('src/ui/index.tsx'),
  offscreen: paths.rootResolve('src/offscreen/scripts/offscreen.ts'),
};

// Injected as single files: the manifest lists only webextension-polyfill.js
// before content-script.js, and content-script adds pageProvider.js to the
// page with one script tag. No split may move their code into other chunks.
const UNSPLIT_ENTRIES = ['content-script', 'pageProvider'];

const HTML_PAGES = [
  { filename: 'popup.html', template: paths.popupHtml, chunk: 'ui' },
  {
    filename: 'notification.html',
    template: paths.notificationHtml,
    chunk: 'ui',
  },
  { filename: 'index.html', template: paths.indexHtml, chunk: 'ui' },
  { filename: 'desktop.html', template: paths.desktopHtml, chunk: 'ui' },
  {
    filename: 'background.html',
    template: paths.backgroundHtml,
    chunk: 'background',
  },
  {
    filename: 'offscreen.html',
    template: paths.offscreenHtml,
    chunk: 'offscreen',
  },
];

const PROVIDED_GLOBALS = {
  Buffer: ['buffer', 'Buffer'],
  process: 'process',
  dayjs: 'dayjs',
};

const WATCH_OPTIONS = {
  ignored: [
    '**/public',
    '**/node_modules',
    '**/dist/**',
    '**/dist-mv2/**',
    '**/tmp/**',
  ],
  followSymlinks: false,
  // native file events by default; set WEBPACK_POLL=1000 where they don't
  // arrive (network drives, some VMs)
  ...(process.env.WEBPACK_POLL && {
    poll: Number(process.env.WEBPACK_POLL),
  }),
};

const devtoolFor = (mode) =>
  ({
    // separate .map files: inline maps roughly double every bundle in memory
    dev: 'cheap-module-source-map',
    hot: 'inline-cheap-module-source-map',
    // release.js sets `sourcemap`, then moves the maps to tmp/sourcemaps
    pro: process.env.sourcemap ? 'hidden-source-map' : false,
    debug: false,
    sourcemap: 'hidden-source-map',
  }[mode]);

// swc only strips types and compiles JSX; tsrs type-checks beside the build.
// The options reproduce what tsc emitted for tsconfig.json (target ES2020,
// experimentalDecorators).
const swcLoader = ({ parser, reactRefresh }) => ({
  loader: 'swc-loader',
  options: {
    jsc: {
      parser,
      target: 'es2020',
      transform: {
        // Below ES2022 tsc assigns class fields in the constructor. swc's
        // default defines them, which resets a field a base constructor set.
        useDefineForClassFields: false,
        // background/controller marks RPC methods PRIVATE, SAFE or APPROVAL
        // with @Reflect.metadata; rpcFlow reads the marks.
        legacyDecorator: true,
        decoratorMetadata: true,
        react: {
          runtime: 'classic',
          // swc emits React Refresh registrations only in development mode,
          // and never in .ts files, so hooks there get no refresh signature.
          development: reactRefresh,
          refresh: reactRefresh,
        },
      },
    },
  },
});

const scriptRule = ({ reactRefresh = false }) => {
  const ts = swcLoader({
    parser: { syntax: 'typescript', decorators: true },
    reactRefresh,
  });
  return {
    test: /\.jsx?$|\.tsx?$/,
    exclude: /node_modules/,
    oneOf: [
      {
        // prevent webpack remove this file's output even it's not been used in entry
        sideEffects: true,
        test: /[\\/]pageProvider[\\/]index.ts/,
        ...ts,
      },
      {
        test: /\.tsx$/,
        ...swcLoader({
          parser: { syntax: 'typescript', tsx: true, decorators: true },
          reactRefresh,
        }),
      },
      { test: /\.ts$/, ...ts },
      swcLoader({
        parser: { syntax: 'ecmascript', jsx: true },
        reactRefresh,
      }),
    ],
  };
};

const styleRules = ({ disableStyleSourceMap }) => {
  const sourceMapOption = disableStyleSourceMap ? { sourceMap: false } : {};
  return [
    {
      test: /\.css$/,
      use: [
        {
          loader: 'style-loader',
        },
        {
          loader: 'css-loader',
          options: {
            importLoaders: 1,
            ...sourceMapOption,
          },
        },
        {
          loader: 'postcss-loader',
          options: {
            ...sourceMapOption,
          },
        },
      ],
    },
  ];
};

const ASSET_RULES = [
  {
    test: /\.svg$/,
    use: [
      {
        // antd 6 anchors popups to the trigger child's ref, not findDOMNode.
        loader: '@svgr/webpack',
        options: { ref: true },
      },
      {
        loader: 'url-loader',
        options: {
          limit: false,
          outputPath: 'generated/svgs',
        },
      },
    ],
  },
  {
    test: /\.(png|jpe?g|gif)$/i,
    loader: 'file-loader',
    options: {
      name: '[name].[ext]',
      outputPath: 'generated/images',
    },
  },
  {
    test: /\.md$/,
    use: 'raw-loader',
  },
];

// Firefox builds split every bundle but the injected ones into chunks of at
// most 4MB.
const firefoxSplitChunks = {
  chunks: (chunk) => !UNSPLIT_ENTRIES.includes(chunk.name),
  minSize: 10000,
  maxSize: 4000000,
  minChunks: 1,
  maxAsyncRequests: 30,
  maxInitialRequests: 30,
};

const firefoxCacheGroups = {
  vendors: {
    test: /[\\/]node_modules[\\/]/,
    name: 'vendors',
    priority: -10,
    reuseExistingChunk: true,
  },
  default: {
    minChunks: 2,
    priority: -20,
    reuseExistingChunk: true,
  },
};

const splitChunksFor = (target) => ({
  ...(target.isFirefox && firefoxSplitChunks),
  cacheGroups: {
    // its own file in every build: the manifest loads it before
    // content-script.js, and every page shares it
    'webextension-polyfill': {
      minSize: 0,
      test: /[\\/]node_modules[\\/]webextension-polyfill/,
      name: 'webextension-polyfill',
      chunks: 'all',
      priority: 100,
    },
    ...(target.isFirefox && firefoxCacheGroups),
  },
});

const copyPatternsFor = (target, manifestFilename) => {
  const dist = target.outputPath;
  return [
    { from: paths.rootResolve('_raw'), to: dist },
    {
      from: paths.rootResolve(
        `src/manifest/${target.name}/${manifestFilename}`
      ),
      to: path.resolve(dist, 'manifest.json'),
    },
    // MV3 runs Trezor Connect from @trezor/connect-webextension, MV2 from
    // @trezor/connect-web
    {
      from: target.isMv3
        ? require.resolve(
            '@trezor/connect-webextension/build/content-script.js'
          )
        : require.resolve(
            '@trezor/connect-web/lib/webextension/trezor-content-script.js'
          ),
      to: path.resolve(dist, './vendor/trezor/trezor-content-script.js'),
    },
    {
      from: require.resolve(
        '@trezor/connect-web/lib/webextension/trezor-usb-permissions.js'
      ),
      to: path.resolve(dist, './vendor/trezor-usb-permissions.js'),
    },
    ...(target.isMv3
      ? [
          {
            from: require.resolve(
              '@trezor/connect-web/lib/webextension/trezor-usb-permissions.html'
            ),
            to: path.resolve(dist, './trezor-usb-permissions.html'),
          },
        ]
      : []),
  ];
};

// tsconfig.json's "paths" as webpack aliases. "@/*": ["./src/*"] becomes
// "@": src; a pattern without "*" matches only that exact import ("x$").
// TypeScript 7 (tsrs) has no baseUrl, so paths are relative to tsconfig.json.
const tsconfigPathAliases = () => {
  const ts = require('typescript');
  const file = paths.rootResolve('tsconfig.json');
  const { config, error } = ts.readConfigFile(file, ts.sys.readFile);
  if (error) {
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  }
  const withoutStar = (pattern) => pattern.replace(/\/\*$/, '');
  return Object.fromEntries(
    Object.entries(config.compilerOptions.paths).map(([pattern, targets]) => {
      if (pattern.includes('*') && !pattern.endsWith('/*')) {
        throw new Error(`tsconfig.json path ${pattern}: "*" must end it`);
      }
      return [
        pattern.endsWith('/*') ? withoutStar(pattern) : `${pattern}$`,
        targets.map((target) => paths.rootResolve(withoutStar(target))),
      ];
    })
  );
};

// minimizer-webpack-plugin runs swcMinify in child processes, not worker
// threads (swcMinify opts out of them), and each process holds its own copy
// of the asset it minifies. Memory-limited CI runners lower the process count
// via TERSER_PARALLEL (named before the switch to SWC); unset keeps the
// plugin's default.
const swcMinimizer = () =>
  new MinimizerPlugin({
    parallel: process.env.TERSER_PARALLEL
      ? Number(process.env.TERSER_PARALLEL)
      : true,
    minify: {
      // SWC takes the same compress options and minifies far faster than
      // Terser, with less memory
      implementation: MinimizerPlugin.swcMinify,
      options: {
        compress: {
          pure_funcs: ['console.log', 'console.debug', 'console.info'],
        },
      },
    },
  });

// Warden (it writes SecSDK/policy.json) runs in pro and debug, the Sentry
// plugin in sourcemap.
const modePluginsFor = (mode, { outputPath, appVersion }) =>
  ({
    pro: [new WardenPlugin({ dev: false })],
    debug: [new WardenPlugin({ dev: false })],
    sourcemap: [createSentryWebpackPlugin({ outputPath, release: appVersion })],
  }[mode] || []);

function createConfig({ target: targetName, mode } = {}) {
  if (!MODES.includes(mode)) {
    throw new Error(
      `Unknown build mode ${JSON.stringify(
        mode
      )}, expected one of: ${MODES.join(', ')}`
    );
  }
  const target = getTarget(targetName);
  const isDev = mode === 'dev' || mode === 'hot';

  // chrome-mv3 builds other than pro use manifest.dev.json
  const manifestFilename = resolveManifestFilename({
    manifestType: target.name,
    buildEnv: mode,
  });
  const appVersion =
    process.env.VERSION ||
    resolveManifestVersion({ manifestType: target.name, buildEnv: mode });
  const gitHash = child_process
    .execSync('git rev-parse HEAD')
    .toString()
    .trim()
    .slice(0, 8);

  const sharedPlugins = [
    new webpack.ProvidePlugin(PROVIDED_GLOBALS),
    new webpack.DefinePlugin({
      'process.env.version': JSON.stringify(`version: ${appVersion}`),
      'process.env.release': JSON.stringify(appVersion),
      'process.env.RABBY_BUILD_GIT_HASH': JSON.stringify(gitHash),
      'process.env.ETHERSCAN_KEY': JSON.stringify(process.env.ETHERSCAN_KEY),
      'process.env.RABBY_SENTRY_DSN': JSON.stringify(
        process.env.RABBY_SENTRY_DSN
      ),
      'process.env.RABBY_MIXPANEL_TOKEN': JSON.stringify(
        process.env.RABBY_MIXPANEL_TOKEN
      ),
      // lets code drop the other manifest's modules at build time
      'process.env.IS_MANIFEST_MV3': JSON.stringify(target.isMv3),
      'process.env.BUILD_ENV': JSON.stringify(isDev ? 'DEV' : 'PRO'),
      ...(['dev', 'hot', 'debug'].includes(mode) && {
        'process.env.DEBUG': true,
      }),
    }),
    new CopyPlugin({ patterns: copyPatternsFor(target, manifestFilename) }),
  ];
  const resolve = {
    alias: {
      dexie$: paths.rootResolve(
        `node_modules/dexie/${
          mode === 'pro' || mode === 'sourcemap'
            ? 'import-wrapper-prod.mjs'
            : 'import-wrapper.mjs'
        }`
      ),
      moment: require.resolve('dayjs'),
      ...tsconfigPathAliases(),
    },
    fallback: {
      stream: require.resolve('stream-browserify'),
      crypto: require.resolve('crypto-browserify'),
      url: require.resolve('url'),
      zlib: require.resolve('browserify-zlib'),
      https: require.resolve('https-browserify'),
      http: require.resolve('stream-http'),
      vm: false,
    },
    extensions: ['.ts', '.tsx', '.js', '.jsx'],
  };

  const compilerConfig = ({ name, entry, reactRefresh, extraPlugins }) => ({
    ...(name && { name }),
    mode: isDev ? 'development' : 'production',
    devtool: devtoolFor(mode),
    entry,
    output: {
      path: target.outputPath,
      filename: '[name].js',
      publicPath: '/',
      ...(mode === 'dev' && { pathinfo: false }),
    },
    // production builds always start clean
    ...(isDev && {
      cache: {
        type: 'filesystem',
        // one cache per mode, target (mv2 and mv3 define different
        // constants) and hot compiler
        name: [mode, target.name, name].filter(Boolean).join('-'),
        buildDependencies: {
          config: [
            __filename,
            paths.rootResolve('tsconfig.json'),
            paths.rootResolve('postcss.config.js'),
          ],
        },
      },
      // dev:hot's middleware runs the watcher itself
      watch: mode === 'dev',
      watchOptions: WATCH_OPTIONS,
    }),
    module: {
      rules: [
        scriptRule({ reactRefresh }),
        ...styleRules({
          disableStyleSourceMap:
            !!process.env.sourcemap || mode === 'sourcemap',
        }),
        ...ASSET_RULES,
      ],
    },
    plugins: [
      ...HTML_PAGES.filter((page) => page.chunk in entry).map(
        (page) =>
          new HtmlWebpackPlugin({
            inject: true,
            template: page.template,
            chunks: [page.chunk],
            filename: page.filename,
          })
      ),
      ...sharedPlugins,
      ...extraPlugins,
    ],
    resolve,
    stats: 'minimal',
    optimization: {
      splitChunks: splitChunksFor(target),
      // Keep third-party JSON in separate module factories for Warden's package policies.
      ...((mode === 'pro' || mode === 'debug') && {
        concatenateModules: false,
      }),
      ...(mode === 'pro' && { minimize: true, minimizer: [swcMinimizer()] }),
    },
    ...(!isDev && {
      performance: {
        maxEntrypointSize: 2500000,
        maxAssetSize: 2500000,
      },
    }),
    experiments: {
      asyncWebAssembly: true,
      topLevelAwait: true,
    },
  });

  if (mode !== 'hot') {
    return compilerConfig({
      entry: ENTRIES,
      reactRefresh: false,
      extraPlugins: modePluginsFor(mode, {
        outputPath: target.outputPath,
        appVersion,
      }),
    });
  }

  const ReactRefreshWebpackPlugin = require('@pmmmwh/react-refresh-webpack-plugin');
  const devPort = require('./dev-port');
  const { ui, ...otherEntries } = ENTRIES;
  return [
    compilerConfig({
      name: 'ui',
      entry: {
        ui: [
          `webpack-hot-middleware/client?path=http://localhost:${devPort}/__webpack_hmr&timeout=20000&reload=true`,
          ui,
        ],
      },
      reactRefresh: true,
      extraPlugins: [
        new webpack.HotModuleReplacementPlugin(),
        new ReactRefreshWebpackPlugin({
          overlay: {
            sockIntegration: 'whm',
          },
        }),
      ],
    }),
    compilerConfig({
      name: 'other',
      entry: otherEntries,
      reactRefresh: false,
      extraPlugins: [],
    }),
  ];
}

module.exports = { createConfig };
