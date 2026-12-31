/**
 * What the package.json build scripts run:
 *
 *   node build/run.js <mode> <target> [--heap=<MB>]
 *
 * Empties the target's output folder, regenerates the theme CSS, then builds
 * createConfig({ target, mode }) with webpack, or for `hot` starts
 * build/dev-server.js. Modes and targets are listed in build/create-config.js.
 * In dev and hot, tsrs type-checks the project in watch mode beside webpack.
 */
const { spawn, spawnSync } = require('child_process');
const path = require('path');

const { clean } = require('./clean');
const { getTarget } = require('./targets');

// Heap for the webpack process, in MB. It replaces NODE_OPTIONS for that
// process only, as `cross-env NODE_OPTIONS=...` did before.
const HEAP_MB = {
  dev: 8192,
  hot: 8192,
  pro: 12288,
  debug: 12288,
  sourcemap: 12288,
};

let typeChecker = null;

// The same checker as `yarn typecheck` and CI, so dev reports the same type
// errors. tsrs watch mode doesn't run on Windows; there, run yarn typecheck.
const startTypeChecker = () => {
  if (process.platform === 'win32') {
    console.log('tsrs has no watch mode on Windows: run yarn typecheck.\n');
    return;
  }
  typeChecker = spawn(
    process.execPath,
    [
      path.resolve(__dirname, '../node_modules/tsrs/bin/tsrs'),
      '--noEmit',
      '--skipLibCheck',
      '--watch',
      '--preserveWatchOutput',
    ],
    { stdio: 'inherit' }
  );
  process.on('exit', () => typeChecker.kill());
};

const run = (args, env = process.env) => {
  const { status, signal, error } = spawnSync(process.execPath, args, {
    stdio: 'inherit',
    env,
  });
  if (error) throw error;
  if (signal) {
    typeChecker?.kill();
    process.kill(process.pid, signal);
  }
  if (status !== 0) process.exit(status);
};

const [mode, targetName, ...flags] = process.argv.slice(2);
if (!(mode in HEAP_MB)) {
  console.error(
    `usage: node build/run.js <${Object.keys(HEAP_MB).join(
      '|'
    )}> <target> [--heap=<MB>]`
  );
  process.exit(1);
}
const target = getTarget(targetName);
const heapFlag = flags.find((flag) => flag.startsWith('--heap='));
const heap = heapFlag
  ? Number(heapFlag.slice('--heap='.length))
  : HEAP_MB[mode];

// dev-server.js empties it itself, once no other dev:hot is using it
if (mode !== 'hot') clean(target.name);
run([path.resolve(__dirname, '../scripts/make-theme.js')]);

const env = { ...process.env, NODE_OPTIONS: `--max-old-space-size=${heap}` };
if (mode === 'dev' || mode === 'hot') startTypeChecker();
if (mode === 'hot') {
  run([path.resolve(__dirname, 'dev-server.js'), target.name], env);
} else {
  run(
    [
      require.resolve('webpack/bin/webpack.js'),
      '--progress',
      '--env',
      `mode=${mode}`,
      '--env',
      `target=${target.name}`,
    ],
    env
  );
}
