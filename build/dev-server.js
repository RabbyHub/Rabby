const { createHash } = require('crypto');

const express = require('express');
const webpack = require('webpack');
const webpackDevMiddleware = require('webpack-dev-middleware');
const webpackHotMiddleware = require('webpack-hot-middleware');

const { clean } = require('./clean');
const { createConfig } = require('./create-config');
const {
  DEFAULT_PORT,
  DevServerError,
  assertNotRunning,
  listenOnDevPort,
  saveRunning,
} = require('./dev-port');
const { getTarget } = require('./targets');

// code-inspector (click an element in a page to open its source) starts a
// server of its own, so it is added here rather than in createConfig
async function addCodeInspectorPlugin(uiConfig) {
  const [{ codeInspectorPlugin }, inspector] = await Promise.all([
    import('code-inspector-plugin'),
    import('@code-inspector/core'),
  ]);
  // cache: true stops the plugin from stamping the ui cache with a new version
  // at every start, which discarded the whole persistent cache each time
  const plugin = codeInspectorPlugin({ bundler: 'webpack', cache: true });
  const record = {
    port: 0,
    entry: '',
    output: plugin.options.output,
    envDir: process.cwd(),
  };
  await inspector.startServer(plugin.options, record);
  // The inspector port is compiled into the ui entry without webpack seeing
  // it, so the cache is reused only while the port is unchanged.
  const { port } = inspector.getProjectRecord(record);
  uiConfig.cache = { ...uiConfig.cache, version: `inspector-${port}` };
  uiConfig.plugins.push(plugin);
}

async function startDevServer() {
  // node build/dev-server.js <target>；build/run.js 会传入 target
  const { name: target, outputPath } = getTarget(process.argv[2]);
  await assertNotRunning(outputPath);

  const app = express();

  // 设置 CORS 头（必须在其他中间件之前）
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, DELETE, PATCH, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'X-Requested-With, content-type, Authorization'
    );
    next();
  });

  // 扩展页的地址是 chrome-extension://，HMR 客户端没法从中推出端口，端口要在构建
  // 时写进 ui 包，所以先占住端口再生成 webpack 配置
  const server = await listenOnDevPort(app);
  const { port } = server.address();
  if (!process.env.DEV_PORT && port !== DEFAULT_PORT) {
    console.log(`\n端口 ${DEFAULT_PORT} 已被占用，改用 ${port}`);
  }
  saveRunning(outputPath, port);
  // 确认没有别的 dev:hot 在用输出目录之后才能清空它
  clean(target);

  // 每个输出目录用自己的 HMR 路径。端口会在 worktree 之间换手，旧页面连到别人的
  // dev:hot 时只会得到 404，不会收到别人的更新
  const outputId = createHash('sha256')
    .update(outputPath)
    .digest('hex')
    .slice(0, 8);
  const hmrPath = `/__webpack_hmr/${outputId}`;

  // 只对 ui 编译器启用热更新，other 编译器打包 background 等入口
  const [uiConfig, otherConfig] = createConfig({
    target,
    mode: 'hot',
    hmrUrl: `http://localhost:${port}${hmrPath}`,
  });
  await addCodeInspectorPlugin(uiConfig);

  // 创建 webpack 编译器
  const compiler = webpack([uiConfig, otherConfig]);

  // 配置 webpack-dev-middleware
  const devMiddleware = webpackDevMiddleware(compiler, {
    publicPath: uiConfig.output.publicPath,
    stats: 'minimal',
    writeToDisk: true, // 写入磁盘，浏览器扩展需要读取文件
  });

  // 配置 webpack-hot-middleware（只对 ui 编译器）
  const uiCompiler = compiler.compilers.find((c) => c.name === 'ui');
  const hotMiddleware = webpackHotMiddleware(uiCompiler, {
    path: hmrPath,
    log: false,
    heartbeat: 2000,
  });

  // 使用中间件
  app.use(devMiddleware);
  app.use(hotMiddleware);

  // 提供静态文件
  app.use(express.static(outputPath));

  devMiddleware.waitUntilValid(() => {
    console.log(`\n开发服务器运行在 http://localhost:${port}`);
    console.log('等待 Webpack 编译完成...\n');
  });
}

startDevServer().catch((error) => {
  console.error(
    error instanceof DevServerError ? `\n${error.message}\n` : error
  );
  process.exit(1);
});
