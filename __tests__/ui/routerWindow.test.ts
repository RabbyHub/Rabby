/**
 * @jest-environment jsdom
 */
import { createHashRouter } from 'react-router';
import { routerWindow } from '@/ui/router/routerWindow';

// jsdom has no fetch Request. The router builds one per navigation for
// loaders, and these routes have none.
if (typeof Request === 'undefined') {
  (global as any).Request = class {
    method = 'GET';
    constructor(public url: string, public init: RequestInit) {}
    get signal() {
      return this.init.signal;
    }
  };
}

const SECRET = 'test test test test test test test test test test test junk';

const popped = () =>
  new Promise((resolve) =>
    window.addEventListener('popstate', resolve, { once: true })
  );

describe('router location state', () => {
  const router = createHashRouter(
    [
      { path: '/', element: null },
      { path: '/backup', element: null },
      { path: '/next', element: null },
    ],
    { window: routerWindow }
  );

  afterAll(() => router.dispose());

  test('reaches the page it was navigated with', async () => {
    await router.navigate('/backup', { state: { data: SECRET } });

    expect(router.state.location.pathname).toBe('/backup');
    expect(router.state.location.state).toEqual({ data: SECRET });
  });

  test('never reaches window.history', async () => {
    await router.navigate('/next', { state: { data: SECRET } });
    await router.navigate('/backup', {
      state: { data: SECRET },
      replace: true,
    });

    expect(JSON.stringify(window.history.state)).not.toContain(SECRET);
  });

  test('is gone after going back', async () => {
    await router.navigate('/next');
    const pop = popped();
    window.history.back();
    await pop;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(router.state.location.pathname).toBe('/backup');
    expect(router.state.location.state).toBeNull();
  });
});
