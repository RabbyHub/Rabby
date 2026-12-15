import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { SignAdvancedSettings } from '@/ui/views/Approval/components/SignAdvancedSettings';

jest.mock('consts', () => ({ MINIMUM_GAS_LIMIT: 21000 }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: () => null,
}));
jest.mock('@/ui/views/Approval/components/Card', () => ({
  Card: ({ onClick, headline }) =>
    jest.requireActual('react').createElement('button', { onClick }, headline),
}));
jest.mock('ui/component', () => ({
  Popup: ({ open, onClose, children }) =>
    open &&
    jest
      .requireActual('react')
      .createElement(
        'div',
        null,
        jest
          .requireActual('react')
          .createElement('button', { onClick: onClose }, 'Close'),
        children
      ),
}));
jest.mock('antd', () => ({
  Button: 'button',
  Input: 'input',
  Form: Object.assign(({ children }) => children, {
    Item: ({ children }) => children,
  }),
  Tooltip: ({ children }) => children,
}));

describe('advanced transaction settings during a pre-exec refresh', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onChange = jest.fn();
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  const render = (
    gasLimit = 30000,
    nonce = 4,
    recommendGasLimit = gasLimit,
    minimumGasLimit?: number
  ) =>
    act(() =>
      root.render(
        createElement(SignAdvancedSettings, {
          gasLimit: String(gasLimit),
          nonce: String(nonce),
          recommendGasLimit,
          minimumGasLimit,
          recommendNonce: nonce,
          disableNonce: false,
          isReady: true,
          manuallyChangeGasLimit: false,
          onChange,
        })
      )
    );
  const clickButton = (label: string) =>
    act(() =>
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent === label)!
        .click()
    );
  const fields = () => container.querySelectorAll('input');
  const edit = (field: HTMLInputElement, value: string) =>
    act(() => {
      field.value = value;
      Simulate.change(field);
    });

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    onChange.mockClear();
    container = document.createElement('div');
    root = createRoot(container);
    render();
    clickButton('page.signTx.advancedSettings');
  });
  afterEach(() => {
    act(() => root.unmount());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });

  it('keeps a typed limit and confirms it with the latest untouched nonce', () => {
    edit(fields()[0], '65000');
    render(40000, 6);
    expect(Array.from(fields(), (field) => field.value)).toEqual([
      '65000',
      '6',
    ]);
    clickButton('global.confirm');
    expect(onChange).toHaveBeenCalledWith({
      gasLimit: 65000,
      gasLimitEdited: true,
      nonce: 6,
    });
  });

  it.each(['typed', '1.5x'])(
    'marks a %s limit equal to the current value as edited',
    (choice) => {
      if (choice === 'typed') {
        edit(fields()[0], '');
        edit(fields()[0], '30000');
      } else {
        render(30000, 4, 20000);
        act(() =>
          container.querySelector<HTMLElement>('.recommend-times')!.click()
        );
      }
      clickButton('global.confirm');
      expect(onChange).toHaveBeenCalledWith({
        gasLimit: 30000,
        gasLimitEdited: true,
        nonce: 4,
      });
    }
  );

  it('keeps a nonce draft while the untouched limit follows updates', () => {
    edit(fields()[1], '12');
    render(40000, 6);
    clickButton('global.confirm');
    expect(onChange).toHaveBeenCalledWith({ gasLimit: 40000, nonce: 12 });
  });

  it('keeps the 1.5x choice across a refresh and discards both drafts on cancel', () => {
    act(() =>
      container.querySelector<HTMLElement>('.recommend-times')!.click()
    );
    edit(fields()[1], '12');
    render(40000, 6);
    expect(Array.from(fields(), (field) => field.value)).toEqual([
      '45000',
      '12',
    ]);
    clickButton('Close');
    expect(onChange).not.toHaveBeenCalled();
    clickButton('page.signTx.advancedSettings');
    expect(Array.from(fields(), (field) => field.value)).toEqual([
      '40000',
      '6',
    ]);
  });

  it('revalidates the draft when the minimum changes and accepts the exact minimum', () => {
    render(18000, 4, 12000, 12000);
    edit(fields()[0], '12000');
    render(18000, 4, 15000, 15000);
    clickButton('global.confirm');
    expect(onChange).not.toHaveBeenCalled();
    render(18000, 4, 12000, 12000);
    clickButton('global.confirm');
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ gasLimit: 12000 })
    );
  });
});
