import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatBubble, ChatComposer } from '@/ui/terminal/components/Chat';

test('the composer sends on Enter alone, and a bubble draws markup as text', () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const inputRef = createRef<HTMLTextAreaElement>();
  const onSubmit = jest.fn();
  const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const render = (value: string) =>
    act(() =>
      root.render(
        createElement(
          'div',
          null,
          createElement(ChatComposer, {
            inputRef,
            value,
            onChange: jest.fn(),
            onSubmit,
            placeholder: 'Message',
            sendLabel: 'Send',
          }),
          createElement(ChatBubble, { text: '<a href="https://x.io">x</a>' })
        )
      )
    );
  const pressEnter = (init: KeyboardEventInit = {}) =>
    act(() => {
      inputRef.current!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init })
      );
    });
  try {
    render('   ');
    expect(container.querySelector('button')!.disabled).toBe(true);
    pressEnter();
    render(' hello ');
    pressEnter({ shiftKey: true });
    pressEnter({ isComposing: true });
    expect(onSubmit).not.toHaveBeenCalled();
    pressEnter();
    expect(onSubmit).toHaveBeenCalledWith('hello');
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('<a href="https://x.io">x</a>');
  } finally {
    act(() => root.unmount());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
