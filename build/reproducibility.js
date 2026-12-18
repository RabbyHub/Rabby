const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BUILD_ENV_KEYS = [
  'NODE_ENV',
  'BABEL_ENV',
  'RABBY_BUILD_ENV',
  'MANIFEST_TYPE',
  'VERSION',
  'ETHERSCAN_KEY',
  'RABBY_SENTRY_DSN',
  'RABBY_MIXPANEL_TOKEN',
];

const SENSITIVE_ENV_KEYS = new Set([
  'ETHERSCAN_KEY',
  'RABBY_SENTRY_DSN',
  'RABBY_MIXPANEL_TOKEN',
]);

const REQUIRED_BUILD_ENV = [
  'ETHERSCAN_KEY',
  'RABBY_SENTRY_DSN',
  'RABBY_MIXPANEL_TOKEN',
];

function isJunkFile(relativePath) {
  const base = path.posix.basename(relativePath);
  return base === '.DS_Store' || base.startsWith('._');
}

function getGitCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'unknown';
  }
}

function getBuildEnvFingerprint(env = process.env, overrides = {}) {
  const effectiveEnv = { ...env, ...overrides };
  const entries = BUILD_ENV_KEYS.map((name) => {
    const hasValue = Object.prototype.hasOwnProperty.call(effectiveEnv, name);
    const value = hasValue ? String(effectiveEnv[name] ?? '') : undefined;
    return { name, hasValue, value };
  });
  const payload = entries
    .map(
      ({ name, value }) =>
        `${name}=${value === undefined ? '__UNSET__' : value}`
    )
    .join('\n');
  const fingerprint = crypto
    .createHash('sha256')
    .update(payload)
    .digest('hex');
  const status = entries
    .map(({ name, hasValue, value }) => {
      if (!hasValue) {
        return `${name}:unset`;
      }
      if (value === '') {
        return `${name}:empty`;
      }
      return `${name}:${SENSITIVE_ENV_KEYS.has(name) ? 'set' : value}`;
    })
    .join(' ');
  return { fingerprint, status };
}

function assertRequiredBuildEnv(env = process.env) {
  const missing = REQUIRED_BUILD_ENV.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(
      `[Rabby] Missing required build environment variable(s): ${missing.join(
        ', '
      )}`
    );
  }
}

function hashDirectoryTree(dir) {
  const files = fs
    .readdirSync(dir, { recursive: true })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !isJunkFile(file))
    .filter((file) => fs.statSync(path.join(dir, file)).isFile())
    .sort();
  const hash = crypto.createHash('sha256');
  for (const file of files) {
    const digest = crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(dir, file)))
      .digest('hex');
    hash.update(`${digest}  ${file}\n`);
  }
  return { files: files.length, hash: hash.digest('hex') };
}

function hashFile(file) {
  const buffer = fs.readFileSync(file);
  return {
    size: buffer.length,
    md5: crypto.createHash('md5').update(buffer).digest('hex'),
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
  };
}

function logBuildEnvironment(overrides = {}, env = process.env) {
  const { fingerprint, status } = getBuildEnvFingerprint(env, overrides);
  console.log(`[Rabby] env status: ${status}`);
  console.log(`[Rabby] env fingerprint: ${fingerprint}`);
  console.log(`[Rabby] commit: ${getGitCommit()}`);
}

function logBuildArtifacts({
  distDir,
  zipFile,
  overrides = {},
  env = process.env,
}) {
  console.log(`[Rabby] commit: ${getGitCommit()}`);
  if (distDir && fs.existsSync(distDir)) {
    const tree = hashDirectoryTree(distDir);
    console.log(
      `[Rabby] dist tree sha256: ${tree.hash} (${tree.files} files)`
    );
  }
  if (zipFile && fs.existsSync(zipFile)) {
    const zip = hashFile(zipFile);
    console.log(`[Rabby] zip md5: ${zip.md5}`);
    console.log(`[Rabby] zip sha256: ${zip.sha256}`);
    console.log(`[Rabby] zip size: ${zip.size} bytes`);
  }
  const { fingerprint } = getBuildEnvFingerprint(env, overrides);
  console.log(`[Rabby] env fingerprint: ${fingerprint}`);
}

module.exports = {
  BUILD_ENV_KEYS,
  REQUIRED_BUILD_ENV,
  assertRequiredBuildEnv,
  getBuildEnvFingerprint,
  hashDirectoryTree,
  hashFile,
  isJunkFile,
  logBuildArtifacts,
  logBuildEnvironment,
};

if (require.main === module) {
  try {
    assertRequiredBuildEnv();
    console.log('[Rabby] Required build environment is present');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
