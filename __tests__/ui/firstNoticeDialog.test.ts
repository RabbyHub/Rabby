import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { Modal } from 'antd';
import { FirstNoticeDialog } from '@/ui/views/Dashboard/components/FirstNoticeDialog';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split('.').pop() }),
}));

jest.mock('antd', () => ({
  Modal: jest.fn(({ open, title, children, footer, onCancel }: any) =>
    open
      ? require('react').createElement(
          'div',
          { role: 'dialog' },
          title,
          require('react').createElement(
            'button',
            { 'aria-label': 'Close', onClick: onCancel },
            'Close'
          ),
          children,
          footer
        )
      : null
  ),
  Button: ({ onClick, children, className }: any) =>
    require('react').createElement('button', { onClick, className }, children),
}));

describe('first notice dialog', () => {
  let root: Root;
  let container: HTMLDivElement;
  const onClose = jest.fn();
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });
  beforeEach(() => {
    jest.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });

  const updateContent =
    '## Feature:\n- Supports removing scam tokens\n- Improved bridge progress display\n\nThanks for using Rabby';
  const render = (visible = true) =>
    act(() => {
      root.render(
        createElement(FirstNoticeDialog, {
          visible,
          version: '0.94.7',
          updateContent,
          onClose,
        })
      );
    });

  it('shows the installed version and the release notes', () => {
    render();
    expect(container.querySelector('.first-notice-title')?.textContent).toBe(
      'title'
    );
    expect(container.querySelector('.first-notice-version')?.textContent).toBe(
      'V 0.94.7'
    );
    const notes = container.querySelector('.first-notice-notes');
    expect(notes?.querySelector('h2')?.textContent).toBe('Feature:');
    expect(
      Array.from(
        notes?.querySelectorAll('ul > li') ?? [],
        (li) => li.textContent
      )
    ).toEqual([
      'Supports removing scam tokens',
      'Improved bridge progress display',
    ]);
    expect(notes?.querySelector('p')?.textContent).toBe(
      'Thanks for using Rabby'
    );
    expect(((Modal as unknown) as jest.Mock).mock.calls[0][0]).toMatchObject({
      width: 360,
      centered: true,
      destroyOnHidden: true,
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('acknowledges the notice with Got it', () => {
    render();
    act(() =>
      container
        .querySelector<HTMLButtonElement>('.first-notice-button')!
        .click()
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('uses the same acknowledgement callback for cancel / close', () => {
    render();
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="Close"]')!
        .click()
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('follows the visibility prop without acknowledging automatically', () => {
    render(false);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    render(true);
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    render(false);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
