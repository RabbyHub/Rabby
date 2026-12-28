import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { message } from 'antd';
import QRCodeReader from '@/ui/component/QRCodeReader';

const mockDecodeFromVideoDevice = jest.fn();
jest.mock('@zxing/browser', () => ({
  BrowserQRCodeReader: jest.fn().mockImplementation(() => ({
    decodeFromVideoDevice: mockDecodeFromVideoDevice,
  })),
}));
jest.mock('ui/utils', () => ({ openInternalPageInTab: jest.fn() }));
jest.mock('antd', () => ({ message: { error: jest.fn() } }));

// The camera opens asynchronously, so it can open after the reader's page has
// navigated away. The reader used to look its video up by a global id then,
// which threw "element with id 'video' not found" into an error toast on the
// next page.
describe('QRCodeReader after unmount', () => {
  let root: Root;
  let container: HTMLDivElement;
  let openCamera: { resolve: (controls) => void; reject: (e) => void };
  const onSuccess = jest.fn();
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  let consoleLog: jest.SpyInstance;

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(window.navigator, 'mediaDevices', {
      configurable: true,
      value: { enumerateDevices: jest.fn().mockResolvedValue([]) },
    });
    // Unmounting logs the camera's failure.
    consoleLog = jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    consoleLog.mockRestore();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    mockDecodeFromVideoDevice.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          openCamera = { resolve, reject };
        })
    );
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        createElement(QRCodeReader, { onSuccess, needAccessRedirect: false })
      )
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const unmount = () => act(() => root.render(null));
  const decodeCallback = () => mockDecodeFromVideoDevice.mock.calls[0][2];

  it('hands zxing its own video element', () => {
    expect(mockDecodeFromVideoDevice.mock.calls[0][1]).toBe(
      container.querySelector('video')
    );
  });

  it('reports a camera failure while mounted', async () => {
    await act(async () => openCamera.reject(new Error('camera busy')));
    expect(message.error).toHaveBeenCalledWith('camera busy');
  });

  it('shows no error when the camera fails after unmount', async () => {
    unmount();
    await act(async () => openCamera.reject(new Error('camera busy')));
    expect(message.error).not.toHaveBeenCalled();
  });

  it('drops a scan result that arrives after unmount', () => {
    act(() => decodeCallback()({ getText: () => 'ur:first' }));
    expect(onSuccess).toHaveBeenCalledWith('ur:first');
    unmount();
    decodeCallback()({ getText: () => 'ur:late' });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('stops the camera when it opens after unmount', async () => {
    const controls = { stop: jest.fn() };
    unmount();
    await act(async () => openCamera.resolve(controls));
    expect(controls.stop).toHaveBeenCalledTimes(1);
  });
});
