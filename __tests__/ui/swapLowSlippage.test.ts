import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { BridgeSlippage } from '@/ui/views/Bridge/Component/BridgeSlippage';
import {
  getSwapAutoSlippageValue,
  getSwapLowSlippageThreshold,
} from '@/ui/views/Swap/hooks/slippage';

jest.mock('@/ui/state/swap', () => ({ useSwapStore: jest.fn() }));
jest.mock('@/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: () => null,
}));
jest.mock('@/ui/component', () => ({
  Popup: ({ visible, children }: any) => (visible ? children : null),
}));
jest.mock('@/ui/assets/swap/info-row-arrow-right.svg', () => ({
  ReactComponent: () => null,
}));
jest.mock('antd', () => {
  const React = jest.requireActual('react');
  return {
    Button: ({ onClick, children }: any) =>
      React.createElement('button', { onClick }, children),
    Input: React.forwardRef(({ value, onChange, onFocus }: any, ref: any) =>
      React.createElement('input', { ref, value, onChange, onFocus })
    ),
  };
});

const LOW_SLIPPAGE_TIPS =
  'page.swap.low-slippage-may-cause-failed-transactions-due-to-high-volatility';

describe('swap low slippage warning', () => {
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

  const render = (props: {
    type: 'swap' | 'bridge';
    value: string;
    autoSlippage?: boolean;
    autoSuggestSlippage?: string;
    lowSlippageThreshold?: number;
  }) =>
    act(() =>
      root.render(
        createElement(BridgeSlippage, {
          displaySlippage: props.value,
          onChange: jest.fn(),
          autoSlippage: false,
          isCustomSlippage: true,
          setAutoSlippage: jest.fn(),
          setIsCustomSlippage: jest.fn(),
          ...props,
        })
      )
    );

  const isValueWarning = () =>
    !!container.querySelector('.cursor-pointer .text-r-red-default');
  const openPopup = () =>
    act(() => {
      container
        .querySelector<HTMLDivElement>('.cursor-pointer')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  const draftTips = () => container.querySelector('.warning')?.textContent;
  const inputDraft = (value: string) =>
    act(() => {
      const input = container.querySelector('input')!;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

  it('uses 0.5% for volatile pairs and 0.1% for stable pairs', () => {
    expect(getSwapLowSlippageThreshold(false)).toBe(0.5);
    expect(getSwapLowSlippageThreshold(true)).toBe(0.1);
    expect(Number(getSwapAutoSlippageValue(false))).toBeGreaterThanOrEqual(
      getSwapLowSlippageThreshold(false)
    );
    expect(Number(getSwapAutoSlippageValue(true))).toBeGreaterThanOrEqual(
      getSwapLowSlippageThreshold(true)
    );
  });

  it.each(['0.1', '0.3', '0.49'])(
    'warns about a manual %s%% slippage on a volatile pair',
    (value) => {
      render({ type: 'swap', value, lowSlippageThreshold: 0.5 });
      expect(isValueWarning()).toBe(true);

      openPopup();
      expect(draftTips()).toBe(LOW_SLIPPAGE_TIPS);
    }
  );

  it('does not warn about 0.5% on a volatile pair', () => {
    render({ type: 'swap', value: '0.5', lowSlippageThreshold: 0.5 });
    expect(isValueWarning()).toBe(false);

    openPopup();
    expect(draftTips()).toBeUndefined();
  });

  it('keeps the 0.1% threshold on a stable pair', () => {
    render({ type: 'swap', value: '0.1', lowSlippageThreshold: 0.1 });
    expect(isValueWarning()).toBe(false);
    openPopup();
    expect(draftTips()).toBeUndefined();

    inputDraft('0.05');
    expect(draftTips()).toBe(LOW_SLIPPAGE_TIPS);
  });

  it('does not warn about the auto slippage until a low value is typed', () => {
    render({
      type: 'swap',
      value: '1',
      autoSlippage: true,
      autoSuggestSlippage: '0.3',
      lowSlippageThreshold: 0.5,
    });
    expect(isValueWarning()).toBe(false);

    openPopup();
    expect(draftTips()).toBeUndefined();

    inputDraft('0.4');
    expect(draftTips()).toBe(LOW_SLIPPAGE_TIPS);
  });

  it('leaves the bridge threshold at 0.2%', () => {
    render({ type: 'bridge', value: '0.3' });
    expect(isValueWarning()).toBe(false);
    openPopup();
    expect(draftTips()).toBeUndefined();

    inputDraft('0.1');
    expect(draftTips()).toBe(LOW_SLIPPAGE_TIPS);
  });
});
