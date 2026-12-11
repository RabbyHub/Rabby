// react-router writes location state into window.history.state, where back,
// forward and reload bring it back and the browser can save it with the
// session. Pages pass secrets in state (the backup pages get the mnemonic or
// private key), so keep state in memory, as react-router v5's hash history
// did: a page gets the state it was navigated with, and a back, forward or
// reload gets none.
const withoutLocationState = (data: unknown) => {
  if (!data || typeof data !== 'object') return data;
  const { usr: _locationState, ...rest } = data as Record<string, unknown>;
  return rest;
};

const bindTo = <T extends object>(target: T, value: unknown) =>
  typeof value === 'function' ? value.bind(target) : value;

const history = new Proxy(window.history, {
  get(target, prop) {
    if (prop === 'pushState' || prop === 'replaceState') {
      return (data: unknown, unused: string, url?: string | URL | null) =>
        target[prop](withoutLocationState(data), unused, url);
    }
    return bindTo(target, Reflect.get(target, prop, target));
  },
});

// Pass as createHashRouter's `window`.
export const routerWindow = new Proxy(window, {
  get(target, prop) {
    if (prop === 'history') return history;
    return bindTo(target, Reflect.get(target, prop, target));
  },
});
