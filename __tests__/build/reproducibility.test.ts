// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  assertRequiredBuildEnv,
  getBuildEnvFingerprint,
  isJunkFile,
} = require('../../build/reproducibility');

test('env fingerprint is stable and never exposes secret values in status', () => {
  const env = {
    ETHERSCAN_KEY: 'etherscan-secret',
    RABBY_SENTRY_DSN: 'sentry-secret',
    RABBY_MIXPANEL_TOKEN: 'mixpanel-secret',
  };
  const first = getBuildEnvFingerprint(env);
  const second = getBuildEnvFingerprint({ ...env });
  const changed = getBuildEnvFingerprint({
    ...env,
    RABBY_MIXPANEL_TOKEN: 'changed-secret',
  });

  expect(first.fingerprint).toHaveLength(64);
  expect(second.fingerprint).toBe(first.fingerprint);
  expect(changed.fingerprint).not.toBe(first.fingerprint);
  expect(first.status).toContain('ETHERSCAN_KEY:set');
  expect(first.status).toContain('RABBY_SENTRY_DSN:set');
  expect(first.status).toContain('RABBY_MIXPANEL_TOKEN:set');
  expect(first.status).not.toContain('etherscan-secret');
  expect(first.status).not.toContain('sentry-secret');
  expect(first.status).not.toContain('mixpanel-secret');
});

test('required build env check names every missing variable', () => {
  expect(() => assertRequiredBuildEnv({})).toThrow(
    'ETHERSCAN_KEY, RABBY_SENTRY_DSN, RABBY_MIXPANEL_TOKEN'
  );
  expect(() =>
    assertRequiredBuildEnv({
      ETHERSCAN_KEY: 'a',
      RABBY_SENTRY_DSN: 'b',
      RABBY_MIXPANEL_TOKEN: 'c',
    })
  ).not.toThrow();
});

test('zip junk filter excludes macOS metadata only', () => {
  expect(isJunkFile('.DS_Store')).toBe(true);
  expect(isJunkFile('assets/._icon.png')).toBe(true);
  expect(isJunkFile('assets/icon.png')).toBe(false);
});
