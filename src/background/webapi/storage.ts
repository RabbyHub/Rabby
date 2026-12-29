import browser from 'webextension-polyfill';

let cacheMap: Map<string, any>;
// The first read loads all of `storage.local`. Services that read while it is
// in flight share it: at startup several do, and each used to start its own
// read of the whole store, which delays the background becoming ready.
let cacheLoad: Promise<Map<string, any>> | undefined;

const loadCache = () => {
  cacheLoad ??= browser.storage.local.get(null).then(
    (result) => {
      cacheMap = new Map(Object.entries(result ?? {}));
      return cacheMap;
    },
    (e) => {
      cacheLoad = undefined;
      throw e;
    }
  );
  return cacheLoad;
};

const get = async <T = any>(
  prop?: string
): Promise<typeof prop extends void ? any : T> => {
  const cache = cacheMap ?? (await loadCache());
  // Without a key: the whole store.
  return (prop ? cache.get(prop) : Object.fromEntries(cache)) as T;
};

const set = async (prop: string, value: any): Promise<void> => {
  await browser.storage.local.set({ [prop]: value });
  cacheMap.set(prop, value);
};

const remove = async (prop: string): Promise<void> => {
  await browser.storage.local.remove(prop);
  cacheMap?.delete(prop);
};

const byteInUse = async (): Promise<number> => {
  return new Promise((resolve, reject) => {
    if (chrome) {
      chrome.storage.local.getBytesInUse((value) => {
        resolve(value);
      });
    } else {
      reject('ByteInUse only works in Chrome');
    }
  });
};

export default {
  get,
  set,
  remove,
  byteInUse,
};
