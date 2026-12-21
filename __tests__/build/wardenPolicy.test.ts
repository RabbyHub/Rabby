import { escapeRegExp } from 'lodash';
import check from '../../SecSDK/check.json';
import overrides from '../../SecSDK/policy-over.json';
import generated from '../../SecSDK/policy.json';

type PackagePolicy = {
  enable: boolean;
  strict?: boolean;
  global?: Record<string, string>;
  disallow?: string[];
};

const policy: Record<string, PackagePolicy> = generated;

describe('Warden production policy', () => {
  it('approves only exact package names present in the generated policy', () => {
    const expected: Record<string, string[]> = {};
    for (const [pkg, rule] of Object.entries(policy)) {
      expect(pkg).not.toContain('node_modules/');
      for (const name of Object.keys(rule.global || {})) {
        (expected[name] ||= []).push('^' + escapeRegExp(pkg) + '$');
      }
    }
    Object.values(expected).forEach((patterns) => patterns.sort());
    expect(check).toEqual(expected);
  });

  it('applies every override to a bundled package', () => {
    for (const [pkg, rule] of Object.entries(overrides)) {
      expect(policy[pkg]).toBeDefined();
      if (!('global' in rule)) continue;
      if ('allow' in rule.global) {
        expect(policy[pkg].global).toMatchObject(rule.global.allow);
      }
      if ('disallow' in rule.global) {
        expect(policy[pkg].disallow).toEqual(rule.global.disallow);
      }
    }
  });

  it('keeps all other packages in the strict sandbox', () => {
    const exceptions = Object.keys(policy).filter((pkg) => !policy[pkg].enable);
    expect(exceptions).toEqual([
      // MessageEvent.source must equal the actual target window.
      '@metamask/post-message-stream',
      // Sentry binds native iframe functions to its shared global object.
      '@sentry/core',
    ]);
    expect(Object.values(policy).some((rule) => rule.strict === false)).toBe(
      false
    );
  });

  it('limits keyrings and signing helpers to their data and crypto APIs', () => {
    for (const [pkg, rule] of Object.entries(policy)) {
      const name = pkg.split(' > ').pop();
      if (name === '@metamask/browser-passworder') {
        expect(rule.global).toEqual({
          Buffer: 'r',
          CryptoKey: 'r',
          btoa: 'r',
          crypto: 'r',
        });
      } else if (
        name === '@metamask/eth-sig-util' ||
        name === '@rabby-wallet/eth-hd-keyring' ||
        name === '@rabby-wallet/eth-simple-keyring'
      ) {
        expect(rule.global).toEqual({ Buffer: 'r' });
      }
    }
  });

  // Warden checks global names but does not distinguish reads from writes.
  it('keeps write permissions limited to reviewed package and global pairs', () => {
    const writes: Record<string, string[]> = {};
    for (const [pkg, rule] of Object.entries(policy)) {
      for (const [name, access] of Object.entries(rule.global || {})) {
        if (access === 'rw') (writes[pkg] ||= []).push(name);
      }
    }
    expect(writes).toEqual({
      '@onekeyfe/hd-web-sdk': ['$onekey', '_'],
      '@rabby-wallet/page-provider': [
        'ethereum',
        'rabby',
        'rabbyWalletRouter',
        'web3',
      ],
      '@sentry/core': [
        '__SENTRY__',
        '_sentryWrappedDepth',
        'fetch',
        'onerror',
        'onunhandledrejection',
      ],
      '@sentry/utils': ['__SENTRY__'],
      '@walletconnect/core': ['downloadLogsBlobInBrowser'],
      classnames: ['classNames'],
      dexie: ['Promise'],
      ethers: ['_ethers'],
      fflate: ['onmessage'],
      'intersection-observer': [
        'IntersectionObserver',
        'IntersectionObserverEntry',
      ],
      'jpeg-js': ['jpeg-js'],
      jszip: ['clearImmediate', 'setImmediate'],
      lodash: ['_'],
      'lottie-web': ['bodymovin'],
      'regenerator-runtime': ['regeneratorRuntime'],
      tweetnacl: ['nacl'],
      zod: ['__zod_globalConfig', '__zod_globalRegistry'],
    });
  });
});
