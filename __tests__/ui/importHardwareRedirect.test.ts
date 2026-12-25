import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import {
  Location,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
} from 'react-router';
import { KEYRING_CLASS } from '@/constant';
import ImportHardware from '@/ui/views/ImportHardware';

// The hardware buttons open `import/hardware?connectType=...` in a new tab, and
// ImportHardware only redirects. react-router drops a navigate() made while a
// component first renders, so a redirect there leaves the tab blank.
describe('ImportHardware redirect', () => {
  let root: Root;
  let container: HTMLDivElement;
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  // A data router needs `Request`, which jsdom lacks. MemoryRouter's
  // navigate() drops first-render calls the same way.
  const open = async (url: string) => {
    let location: Location | undefined;
    const Probe = () => {
      location = useLocation();
      return null;
    };
    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: [url] },
          createElement(Probe),
          createElement(
            Routes,
            null,
            createElement(Route, {
              path: '/import/hardware',
              element: createElement(ImportHardware),
            }),
            createElement(Route, { path: '*', element: null })
          )
        )
      );
    });
    return location!;
  };

  test('opens address selection for the device', async () => {
    const location = await open('/import/hardware?connectType=TREZOR');

    expect(location.pathname).toBe('/import/select-address');
    const search = new URLSearchParams(location.search);
    expect(search.get('hd')).toBe(KEYRING_CLASS.HARDWARE.TREZOR);
    expect(search.get('source')).toBe('hardware-import');
    expect(location.state).toEqual({
      keyring: KEYRING_CLASS.HARDWARE.TREZOR,
      brand: undefined,
    });
  });

  test('passes the brand on', async () => {
    const location = await open(
      '/import/hardware?connectType=KEYSTONE&brand=Keystone'
    );

    expect(location.pathname).toBe('/import/select-address');
    expect(new URLSearchParams(location.search).get('brand')).toBe('Keystone');
    expect(location.state).toEqual({
      keyring: KEYRING_CLASS.HARDWARE.KEYSTONE,
      brand: 'Keystone',
    });
  });

  test('sends Ledger to its connect page', async () => {
    const location = await open('/import/hardware?connectType=LEDGER');

    expect(location.pathname).toBe('/import/hardware/ledger-connect');
  });

  test('stays put without a connect type', async () => {
    const location = await open('/import/hardware');

    expect(location.pathname).toBe('/import/hardware');
  });
});
