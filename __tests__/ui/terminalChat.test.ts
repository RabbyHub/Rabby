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
    // The send button is an icon, named for those who cannot see it.
    expect(container.querySelector('button')!.disabled).toBe(true);
    expect(container.querySelector('button')!.getAttribute('aria-label')).toBe(
      'Send'
    );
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

test('a completion is put in the input with Tab or the arrow keys, and Escape leaves the text', () => {
  const { container, render, press, unmount } = mount();
  const onSubmit = jest.fn();
  const onChange = jest.fn();
  try {
    render({
      value: 'gas',
      onSubmit,
      onChange,
      completions: [
        { key: 'a', text: 'Gas A' },
        { key: 'b', text: 'Gas B' },
      ],
    });
    press('Tab');
    press('ArrowDown');
    press('ArrowDown');
    press('Enter');
    // Taken, not sent: the text is the user's to change.
    expect(onChange.mock.calls).toEqual([['Gas A'], ['Gas B']]);
    expect(onSubmit).not.toHaveBeenCalled();
    press('Escape');
    expect(container.querySelector('[role="listbox"]')).toBeNull();
    press('Enter');
    expect(onSubmit).toHaveBeenCalledWith('gas');
  } finally {
    unmount();
  }
});

test('a hint is put in the input with Tab, and only while the input is empty', () => {
  const { container, render, press, unmount } = mount();
  const onChange = jest.fn();
  const onSubmit = jest.fn();
  const onDropHint = jest.fn();
  try {
    render({ hint: 'And then?', onChange, onSubmit, onDropHint });
    expect(container.textContent).toContain('And then?');
    // Shift+Tab still leaves the input.
    press('Tab', { shiftKey: true });
    expect(onChange).not.toHaveBeenCalled();
    press('Tab');
    press('Escape');
    render({ value: 'x', hint: 'And then?', onChange, onSubmit, onDropHint });
    expect(container.textContent).not.toContain('And then?');
    press('Tab');
    // Taken once, and nothing was sent by it.
    expect(onChange.mock.calls).toEqual([['And then?']]);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onDropHint).toHaveBeenCalledTimes(1);
  } finally {
    unmount();
  }
});

test('a message that something else goes with can be sent without a text', () => {
  const { render, press, unmount } = mount();
  const onSubmit = jest.fn();
  try {
    render({ onSubmit });
    press('Enter');
    expect(onSubmit).not.toHaveBeenCalled();
    render({ onSubmit, allowEmpty: true });
    press('Enter');
    expect(onSubmit).toHaveBeenCalledWith('');
  } finally {
    unmount();
  }
});
