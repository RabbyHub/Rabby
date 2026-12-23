import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatBubble, ChatComposer } from '@/ui/terminal/components/Chat';

/** A composer over a bubble, drawn until `unmount`. */
const mount = () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const inputRef = createRef<HTMLTextAreaElement>();
  const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  return {
    container,
    render: (props: Partial<Parameters<typeof ChatComposer>[0]>) =>
      act(() =>
        root.render(
          createElement(
            'div',
            null,
            createElement(ChatComposer, {
              inputRef,
              value: '',
              onChange: jest.fn(),
              onSubmit: jest.fn(),
              placeholder: 'Message',
              sendLabel: 'Send',
              ...props,
            }),
            createElement(ChatBubble, { text: '<a href="https://x.io">x</a>' })
          )
        )
      ),
    press: (key: string, init: KeyboardEventInit = {}) =>
      act(() => {
        inputRef.current!.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, ...init })
        );
      }),
    /** Whether the paste was taken from the input. */
    paste: (clipboardData: { files: File[]; getData: () => string }) => {
      const event = Object.assign(
        new Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData }
      );
      act(() => {
        inputRef.current!.dispatchEvent(event);
      });
      return event.defaultPrevented;
    },
    unmount: () => {
      act(() => root.unmount());
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
    },
  };
};

test('the composer sends on Enter alone, and a bubble draws markup as text', () => {
  const { container, render, press, unmount } = mount();
  const onSubmit = jest.fn();
  try {
    render({ value: '   ', onSubmit });
    expect(container.querySelector('button')!.disabled).toBe(true);
    press('Enter');
    render({ value: ' hello ', onSubmit });
    press('Enter', { shiftKey: true });
    press('Enter', { isComposing: true });
    expect(onSubmit).not.toHaveBeenCalled();
    press('Enter');
    expect(onSubmit).toHaveBeenCalledWith('hello');
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('<a href="https://x.io">x</a>');
  } finally {
    unmount();
  }
});

test('a completion is taken with Tab or the arrow keys, and Escape leaves the text', () => {
  const { container, render, press, unmount } = mount();
  const onSubmit = jest.fn();
  const onComplete = jest.fn();
  try {
    render({
      value: 'gas',
      onSubmit,
      onComplete,
      completions: [
        { key: 'a', text: 'Gas A' },
        { key: 'b', text: 'Gas B' },
      ],
    });
    press('Tab');
    press('ArrowDown');
    press('ArrowDown');
    press('Enter');
    expect(onComplete.mock.calls).toEqual([['a'], ['b']]);
    expect(onSubmit).not.toHaveBeenCalled();
    press('Escape');
    expect(container.querySelector('[role="listbox"]')).toBeNull();
    press('Enter');
    expect(onSubmit).toHaveBeenCalledWith('gas');
  } finally {
    unmount();
  }
});

test('a hint is taken with Tab, and only while the input is empty', () => {
  const { container, render, press, unmount } = mount();
  const onTakeHint = jest.fn();
  const onDropHint = jest.fn();
  try {
    render({ hint: 'And then?', onTakeHint, onDropHint });
    expect(container.textContent).toContain('And then?');
    // Shift+Tab still leaves the input.
    press('Tab', { shiftKey: true });
    expect(onTakeHint).not.toHaveBeenCalled();
    press('Tab');
    press('Escape');
    render({ value: 'x', hint: 'And then?', onTakeHint, onDropHint });
    expect(container.textContent).not.toContain('And then?');
    press('Tab');
    expect(onTakeHint).toHaveBeenCalledTimes(1);
    expect(onDropHint).toHaveBeenCalledTimes(1);
  } finally {
    unmount();
  }
});

test('a picture pasted alone is handed over, and can be sent without a text', () => {
  const { render, press, paste, unmount } = mount();
  const onPasteImage = jest.fn();
  const onSubmit = jest.fn();
  const image = new File(['x'], 'shot.png', { type: 'image/png' });
  try {
    render({ onPasteImage, onSubmit });
    // Copied text that comes with a picture of itself stays text.
    expect(paste({ files: [image], getData: () => 'cell' })).toBe(false);
    expect(onPasteImage).not.toHaveBeenCalled();
    expect(paste({ files: [image], getData: () => '' })).toBe(true);
    expect(onPasteImage).toHaveBeenCalledWith(image);
    press('Enter');
    expect(onSubmit).not.toHaveBeenCalled();
    render({ onPasteImage, onSubmit, allowEmpty: true });
    press('Enter');
    expect(onSubmit).toHaveBeenCalledWith('');
  } finally {
    unmount();
  }
});
