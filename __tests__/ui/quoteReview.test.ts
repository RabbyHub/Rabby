import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { tokenPriceImpact } from '@/ui/utils/quote';
import { QuoteReview } from '@/ui/views/Bridge/Component/QuoteReview';
import { DirectSignToConfirmBtn } from '@/ui/component/ToConfirmButton';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/ui/hooks/useMiniApprovalDirectSign', () => ({
  supportedHardwareDirectSign: () => false,
}));
jest.mock('@/ui/component/MiniSignV2/state', () => ({
  useSignatureStoreOf: () => ({
    txsCalcLength: 1,
    hasForbiddenCheckError: mockForbidden,
  }),
}));
jest.mock('@/ui/component/Popup', () => ({
  __esModule: true,
  default: ({ open, closable, onCancel, children }) =>
    React.createElement(
      'section',
      { hidden: !open },
      closable && React.createElement('button', { onClick: onCancel }, 'Close'),
      children
    ),
}));

let mockForbidden = false;
describe('Swap and Bridge price detail', () => {
  let root: Root;
  let container: HTMLElement;
  const submit = jest.fn();
  const retry = jest.fn();
  const resume = jest.fn();
  const render = (
    overrides: Partial<React.ComponentProps<typeof QuoteReview>> = {}
  ) => {
    act(() =>
      root.render(
        React.createElement(
          QuoteReview,
          {
            active: true,
            insufficient: false,
            loading: false,
            noQuote: false,
            ready: true,
            submitting: false,
            blocked: false,
            reviewKey: 'first',
            actionLabel: 'Swap',
            onRetry: retry,
            renderAction: (detail, disabled) =>
              React.createElement(DirectSignToConfirmBtn, {
                title: detail ? 'Confirm' : 'Swap',
                signatureInstance: {} as React.ComponentProps<
                  typeof DirectSignToConfirmBtn
                >['signatureInstance'],
                onConfirm: submit,
                onCancel: resume,
                isConfirmation: detail,
                disabled,
              }),
            ...overrides,
          },
          React.createElement('div', { id: 'gas' })
        )
      )
    );
  };
  const button = (text: string) =>
    Array.from(container.querySelectorAll('button')).find(
      (el) => !el.closest('[hidden]') && el.textContent === text
    );
  const click = (text: string) => act(() => button(text)!.click());
  const agree = () =>
    act(() =>
      container.querySelector<HTMLElement>('.rabby-checkbox__wrapper')!.click()
    );

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockForbidden = false;
    submit.mockClear();
    retry.mockClear();
    resume.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('keeps the normal two clicks on the page and the same gas component in the sheet', () => {
    render();
    const gas = container.querySelector('#gas');
    expect(gas).toBeTruthy();
    click('Swap');
    expect(submit).not.toHaveBeenCalled();
    click('global.confirm');
    expect(submit).toHaveBeenCalledTimes(1);
    click('page.swap.priceDetail');
    expect(container.querySelector('#gas')).toBe(gas);
    click('Confirm');
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it('routes a newly reported warning through review and clears consent on refresh and close', () => {
    render();
    const warning = 'Price Impact -7.50%';
    render({ warning });
    click('Swap');
    expect(submit).not.toHaveBeenCalled();
    expect(button('Confirm')?.disabled).toBe(true);
    agree();
    expect(button('Confirm')?.disabled).toBe(false);
    render({ warning, reviewKey: 'second' });
    expect(button('Confirm')?.disabled).toBe(true);
    agree();
    click('Close');
    click(warning);
    expect(button('Confirm')?.disabled).toBe(true);
    agree();
    click('Confirm');
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('releases a pending confirmation when gas risk arrives after the first click', () => {
    render();
    click('Swap');
    render({ warning: 'High gas fee' });
    expect(resume).toHaveBeenCalledTimes(1);
    click('Swap');
    expect(button('Confirm')?.disabled).toBe(true);
    expect(submit).not.toHaveBeenCalled();
  });

  it('does not override gas or signer blocks and disables a refreshing quote', () => {
    render({ blocked: true, warning: 'Check gas' });
    click('Check gas');
    expect(button('Confirm')?.disabled).toBe(true);
    mockForbidden = true;
    render();
    expect(button('Confirm')?.disabled).toBe(true);
    mockForbidden = false;
    render({ loading: true, ready: false, noQuote: true });
    expect(container.textContent).not.toContain('global.Loading');
    expect(container.textContent).not.toContain('page.swap.no-quote-found');
    expect(button('Confirm')?.disabled).toBe(true);
    render({ active: false });
    expect(button('Confirm')).toBeUndefined();
    expect(submit).not.toHaveBeenCalled();
  });

  it('hides the price detail row during loading and restores it when ready', () => {
    render({ loading: true, ready: false });
    expect(container.querySelector('[aria-live="polite"]')).toBeNull();
    expect(button('Swap')?.disabled).toBe(true);
    render();
    expect(button('page.swap.priceDetail')).toBeDefined();
    render({ loading: true, ready: false, insufficient: true });
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe(
      'page.swap.insufficient-balance'
    );
  });

  it('offers retry only for a failed quote, without opening the sheet', () => {
    for (const options of [
      { loading: true },
      { insufficient: true },
      { active: false },
    ]) {
      render({ ...options, ready: false, noQuote: true });
      expect(button('page.swap.priceDetail')).toBeUndefined();
      expect(button('page.swap.retryQuote')).toBeUndefined();
    }
    render({ ready: false, noQuote: true });
    click('page.swap.retryQuote');
    expect(retry).toHaveBeenCalledTimes(1);
    expect(button('Confirm')).toBeUndefined();
    expect(submit).not.toHaveBeenCalled();
  });
});

it('uses the unrounded 5% loss threshold and never renders an invalid percentage', () => {
  const token = { price: 1 };
  expect(tokenPriceImpact(token, token, 100, 95)).toEqual({
    displayDiff: '-5.00%',
    showLoss: true,
    lossUsd: '5',
  });
  expect(tokenPriceImpact(token, token, 100, 95.001)?.showLoss).toBe(false);
  expect(tokenPriceImpact(token, token, 100, 102)?.displayDiff).toBe('2.00%');
  expect(tokenPriceImpact(token, { price: 0 }, 1, 1)?.showLoss).toBe(true);
  expect(tokenPriceImpact(token, token, 0, 1)).toBeUndefined();
  expect(tokenPriceImpact(token, token, 1, '')).toBeUndefined();
  expect(tokenPriceImpact(token, token, 1, NaN)).toBeUndefined();
});
