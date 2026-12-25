import { getChangelog } from 'changeLogs/index';

import { useAppVersionStore } from '@/ui/state/appVersion';
import { wallet } from '@/ui/wallet';

jest.mock('webextension-polyfill', () => ({
  storage: {
    local: {
      get: jest.fn().mockResolvedValue({}),
    },
  },
  tabs: {
    onCreated: {
      addListener: jest.fn(),
    },
  },
}));

jest.mock('@/ui/wallet', () => ({
  wallet: {
    getIsFirstOpen: jest.fn(),
    updateIsFirstOpen: jest.fn(),
  },
}));

jest.mock(
  'changeLogs/index',
  () => ({
    getChangelog: jest.fn(),
  }),
  { virtual: true }
);

const mockedGetChangelog = getChangelog as jest.Mock;
const mockedGetIsFirstOpen = wallet.getIsFirstOpen as jest.Mock;
const mockedUpdateIsFirstOpen = wallet.updateIsFirstOpen as jest.Mock;
const originalRelease = process.env.release;

describe('app version store', () => {
  beforeEach(() => {
    mockedGetChangelog.mockReset();
    mockedGetIsFirstOpen.mockReset();
    mockedUpdateIsFirstOpen.mockReset();
    useAppVersionStore.setState({
      firstNotice: false,
      updateContent: '',
      version: '',
    });
  });

  afterAll(() => {
    if (originalRelease === undefined) {
      delete process.env.release;
    } else {
      process.env.release = originalRelease;
    }
  });

  test('uses the existing app version defaults', () => {
    expect(useAppVersionStore.getState()).toMatchObject({
      firstNotice: false,
      updateContent: '',
      version: '',
    });
  });

  test('shows the installed version notes in the user locale on first open', async () => {
    process.env.release = '9.9.9';
    mockedGetIsFirstOpen.mockResolvedValue(true);
    mockedGetChangelog.mockReturnValue('- Release notes');

    await useAppVersionStore.getState().checkIfFirstLoginAsync('zh-CN');

    expect(mockedGetChangelog).toHaveBeenCalledWith('9.9.9', 'zh-CN');
    expect(useAppVersionStore.getState()).toMatchObject({
      firstNotice: true,
      updateContent: '- Release notes',
      version: '9.9.9',
    });
  });

  test('stays hidden on first open of a release without notes', async () => {
    process.env.release = '9.9.9';
    mockedGetIsFirstOpen.mockResolvedValue(true);
    mockedGetChangelog.mockReturnValue('');

    await useAppVersionStore.getState().checkIfFirstLoginAsync();

    expect(mockedGetChangelog).toHaveBeenCalledWith('9.9.9', 'en');
    expect(useAppVersionStore.getState().firstNotice).toBe(false);
  });

  test('dismisses the notice and updates the background preference', () => {
    useAppVersionStore.setState({ firstNotice: true });

    useAppVersionStore.getState().afterFirstLogin();

    expect(useAppVersionStore.getState().firstNotice).toBe(false);
    expect(mockedUpdateIsFirstOpen).toHaveBeenCalledTimes(1);
  });

  test('hides even a stale visible notice when the background suppresses a manual upgrade', async () => {
    mockedGetIsFirstOpen.mockResolvedValue(false);
    useAppVersionStore.setState({ firstNotice: true });

    await useAppVersionStore.getState().checkIfFirstLoginAsync();

    expect(useAppVersionStore.getState().firstNotice).toBe(false);
    expect(mockedGetChangelog).not.toHaveBeenCalled();
    expect(mockedUpdateIsFirstOpen).not.toHaveBeenCalled();
  });
});
