import { readFileSync } from 'fs';
import { resolve } from 'path';

const mockRuntime: { id?: string; reload: jest.Mock } = {
  id: 'rabby',
  reload: jest.fn(),
};
let mockRuntimeMissing = false;
jest.mock('webextension-polyfill', () => ({
  get runtime() {
    return mockRuntimeMissing ? undefined : mockRuntime;
  },
}));

import {
  isExtensionContextInvalidated,
  reloadExtension,
} from '@/ui/utils/extensionContext';

beforeEach(() => {
  mockRuntimeMissing = false;
  mockRuntime.id = 'rabby';
  mockRuntime.reload.mockReset();
});

describe('reloadExtension', () => {
  it('reloads the extension while the page is attached to it', () => {
    expect(isExtensionContextInvalidated()).toBe(false);
    expect(reloadExtension()).toBe(true);
    expect(mockRuntime.reload).toHaveBeenCalledTimes(1);
  });

  // RABBY-5N1: the Reload button of the bootstrap fallback threw this.
  it('returns false instead of throwing once the context is invalidated', () => {
    mockRuntime.reload.mockImplementation(() => {
      throw new Error('Extension context invalidated.');
    });
    expect(reloadExtension()).toBe(false);
  });

  it.each([
    ['runtime.id is cleared', () => (mockRuntime.id = undefined)],
    ['runtime is gone', () => (mockRuntimeMissing = true)],
  ])('does not call reload when %s', (_case, detach) => {
    detach();
    expect(isExtensionContextInvalidated()).toBe(true);
    expect(reloadExtension()).toBe(false);
    expect(mockRuntime.reload).not.toHaveBeenCalled();
  });

  it('still throws other reload failures', () => {
    mockRuntime.reload.mockImplementation(() => {
      throw new Error('reload is not allowed');
    });
    expect(() => reloadExtension()).toThrow('reload is not allowed');
  });
});

describe('bootstrap fallback copy', () => {
  it('has the reopen hint in every locale', () => {
    const locales: { code: string }[] = JSON.parse(
      readFileSync(resolve(__dirname, '../../_raw/locales/index.json'), 'utf8')
    );
    expect(locales.length).toBeGreaterThan(1);
    locales.forEach(({ code }) => {
      const messages = JSON.parse(
        readFileSync(
          resolve(__dirname, `../../_raw/locales/${code}/messages.json`),
          'utf8'
        )
      );
      expect(messages.global.reopenRabbyAfterContextLoss).toEqual(
        expect.stringContaining('Rabby')
      );
    });
  });
});
