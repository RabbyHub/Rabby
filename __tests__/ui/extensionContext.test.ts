import { readFileSync } from 'fs';
import { resolve } from 'path';

const mockRuntime: {
  id?: string;
  reload: jest.Mock;
  sendMessage: jest.Mock;
} = {
  id: 'rabby',
  reload: jest.fn(),
  sendMessage: jest.fn(),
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
  sendMessageUnlessContextLost,
} from '@/ui/utils/extensionContext';

beforeEach(() => {
  mockRuntimeMissing = false;
  mockRuntime.id = 'rabby';
  mockRuntime.reload.mockReset();
  mockRuntime.sendMessage.mockReset();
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

describe('sendMessageUnlessContextLost', () => {
  const message = { type: 'getBackgroundReady' };

  it('returns the pending answer while the page is attached', async () => {
    mockRuntime.sendMessage.mockResolvedValue({ data: { ready: true } });
    await expect(sendMessageUnlessContextLost(message)).resolves.toEqual({
      data: { ready: true },
    });
    expect(mockRuntime.sendMessage).toHaveBeenCalledWith(message);
  });

  it('passes a rejection through, so the caller can retry', async () => {
    mockRuntime.sendMessage.mockRejectedValue(
      new Error('Could not establish connection. Receiving end does not exist.')
    );
    await expect(sendMessageUnlessContextLost(message)).rejects.toThrow(
      'Receiving end does not exist'
    );
  });

  // RABBY-5DX: the bootstrap retry threw this from a timer.
  it('returns null when sendMessage throws for a lost context', () => {
    mockRuntime.sendMessage.mockImplementation(() => {
      throw new Error('Extension context invalidated.');
    });
    expect(sendMessageUnlessContextLost(message)).toBeNull();
  });

  it('returns null when the runtime is gone', () => {
    mockRuntimeMissing = true;
    expect(sendMessageUnlessContextLost(message)).toBeNull();
  });

  it('still throws other synchronous failures', () => {
    mockRuntime.sendMessage.mockImplementation(() => {
      throw new TypeError('message is not serializable');
    });
    expect(() => sendMessageUnlessContextLost(message)).toThrow(
      'message is not serializable'
    );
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
