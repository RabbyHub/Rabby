import chrome from 'sinon-chrome';
import { TextEncoder, TextDecoder } from 'util';

// from https://github.com/clarkbw/jest-webextension-mock/blob/master/src/setup.js
global.chrome = chrome;
(global as any).browser = chrome;

const stores = {
  local: {} as Record<string, unknown>,
  session: {} as Record<string, unknown>,
};

const createStorageArea = (store: Record<string, unknown>) => ({
  get: jest.fn(
    async (keys?: string | string[] | Record<string, unknown> | null) => {
      if (keys === null || keys === undefined) return { ...store };
      if (typeof keys === 'string') {
        return Object.prototype.hasOwnProperty.call(store, keys)
          ? { [keys]: store[keys] }
          : {};
      }
      if (Array.isArray(keys)) {
        return Object.fromEntries(
          keys
            .filter((key) => Object.prototype.hasOwnProperty.call(store, key))
            .map((key) => [key, store[key]])
        );
      }
      return Object.fromEntries(
        Object.entries(keys).map(([key, fallback]) => [
          key,
          Object.prototype.hasOwnProperty.call(store, key)
            ? store[key]
            : fallback,
        ])
      );
    }
  ),
  set: jest.fn(async (values: Record<string, unknown>) => {
    Object.assign(store, values);
  }),
  remove: jest.fn(async (keys: string | string[]) => {
    for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key];
  }),
  clear: jest.fn(async () => {
    Object.keys(store).forEach((key) => delete store[key]);
  }),
  getBytesInUse: jest.fn(async () => 0),
});

const storageAreas = {
  local: createStorageArea(stores.local),
  session: createStorageArea(stores.session),
};

chrome.runtime.getManifest.returns({
  manifest_version: 3,
  version: '0.0.0-test',
});
// Build-time twin of the MV3 manifest above: webpack's DefinePlugin replaces
// process.env.IS_MANIFEST_MV3 with a literal, and jest has no such step.
// Any non-empty string is truthy, so to test MV2 delete it, never set 'false'.
process.env.IS_MANIFEST_MV3 = 'true';
if (!chrome.storage.session) {
  Object.defineProperty(chrome.storage, 'session', {
    configurable: true,
    value: {},
  });
}
(['local', 'session'] as const).forEach((name) => {
  const target = chrome.storage[name];
  const source = storageAreas[name];
  Object.entries(source).forEach(([method, implementation]) => {
    if (!target[method]) target[method] = jest.fn();
    if (target[method].callsFake) {
      target[method].callsFake(implementation);
    } else {
      target[method].mockImplementation(implementation);
    }
  });
});

export const resetMockExtensionStorage = () => {
  Object.values(stores).forEach((store) =>
    Object.keys(store).forEach((key) => delete store[key])
  );
  Object.values(storageAreas).forEach((area) => {
    area.get.mockClear();
    area.set.mockClear();
    area.remove.mockClear();
    area.clear.mockClear();
    area.getBytesInUse.mockClear();
  });
};

// Firefox specific globals
// if (navigator.userAgent.indexOf('Firefox') !== -1) {
// https://developer.mozilla.org/en-US/Add-ons/WebExtensions/Content_scripts#exportFunction
(global as any).exportFunction = jest.fn((func) => func);
// https://developer.mozilla.org/en-US/Add-ons/WebExtensions/Content_scripts#cloneInto
(global as any).cloneInto = jest.fn((obj) => obj);

// https://stackoverflow.com/questions/68468203/why-am-i-getting-textencoder-is-not-defined-in-jest
Object.assign(global, { TextDecoder, TextEncoder });

// jsdom has no MessageChannel; antd 6's Form (`@rc-component/form`) posts a
// message on one to batch `Form.useWatch` updates into a macrotask.
if (typeof (global as any).MessageChannel === 'undefined') {
  (global as any).MessageChannel = class {
    port1: { onmessage: ((event: { data: unknown }) => void) | null } = {
      onmessage: null,
    };
    port2 = {
      postMessage: (data: unknown) =>
        setTimeout(() => this.port1.onmessage?.({ data })),
    };
  };
}
