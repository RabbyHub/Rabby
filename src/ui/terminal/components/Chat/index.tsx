import React, { useLayoutEffect, useRef } from 'react';
import { cn } from '@/ui/utils/cn';

/** How far from the end still counts as reading the latest message. */
const FOLLOW_DISTANCE = 48;
/** Five lines of the input, with its padding. */
const MAX_INPUT_HEIGHT = 100;

/**
 * The scrolling list of a conversation. It follows new messages while the
 * reader is at the end, and stays where it is while they read back.
 */
export const ChatLog = ({
  active = true,
  followKey,
  label,
  className,
  children,
}: {
  /** False while the conversation is hidden. Showing it goes to the end. */
  active?: boolean;
  /**
   * Changes when a message is added at the end. While it is not set there is
   * nothing to follow, and the list opens at its start.
   */
  followKey?: string | number;
  label: string;
  className?: string;
  children: React.ReactNode;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const atEndRef = useRef(true);
  const shownRef = useRef(false);

  useLayoutEffect(() => {
    const log = ref.current;
    if (!log || followKey === undefined) return;
    const opened = active && !shownRef.current;
    shownRef.current = active;
    if (opened || atEndRef.current) log.scrollTop = log.scrollHeight;
  }, [active, followKey]);

  return (
    <div
      ref={ref}
      role="log"
      aria-label={label}
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-12 overflow-y-auto p-16',
        className
      )}
      onScroll={(event) => {
        const log = event.currentTarget;
        atEndRef.current =
          log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_DISTANCE;
      }}
    >
      {children}
    </div>
  );
};

/**
 * One message. The text is drawn as text and nothing else: no HTML and no
 * links, so nothing in a conversation can send the reader to another site.
 */
export const ChatBubble = ({
  text,
  mine,
  wide,
  note,
  children,
}: {
  text: string;
  /** Sent by the user: drawn on the right. */
  mine?: boolean;
  /** In a conversation wider than a side panel: sized by its width. */
  wide?: boolean;
  /** A line under the bubble, such as a sending state. */
  note?: React.ReactNode;
  /** Shown in the bubble under the text. */
  children?: React.ReactNode;
}) => (
  <div
    className={cn(
      'flex flex-col gap-4',
      wide ? 'max-w-[80%]' : 'max-w-[300px]',
      mine ? 'items-end self-end' : 'items-start self-start'
    )}
  >
    <div
      className={cn(
        'rounded-term-card px-12 py-8 text-term-body-14 font-normal [overflow-wrap:anywhere] whitespace-pre-wrap text-term-title-1',
        mine ? 'bg-term-brand-2' : 'bg-term-card-bg-small'
      )}
    >
      {text}
      {children}
    </div>
    {note}
  </div>
);

/**
 * A longer text of the other side, set on the page without a bubble. Drawn
 * as text and nothing else, as a bubble's is.
 */
export const ChatText = ({ text }: { text: string }) => (
  <p className="m-0 text-term-body-14 font-normal [overflow-wrap:anywhere] whitespace-pre-wrap text-term-text-body">
    {text}
  </p>
);

/** One after the other. The delay is part of the value, which resets it. */
const DOTS = [
  'motion-safe:animate-[pulse_1.2s_ease-in-out_0ms_infinite]',
  'motion-safe:animate-[pulse_1.2s_ease-in-out_200ms_infinite]',
  'motion-safe:animate-[pulse_1.2s_ease-in-out_400ms_infinite]',
];

/** Three dots while an answer is on its way. */
export const ChatThinking = ({ label }: { label: string }) => (
  <p role="status" className="m-0 flex h-18 items-center gap-6">
    <span className="sr-only">{label}</span>
    {DOTS.map((dot) => (
      <span
        key={dot}
        aria-hidden="true"
        className={cn('h-6 w-6 rounded-full bg-term-text-foot', dot)}
      />
    ))}
  </p>
);

/**
 * The input of a conversation, growing with its text up to five lines.
 * Enter sends and Shift+Enter breaks the line.
 */
export const ChatComposer = ({
  inputRef,
  value,
  onChange,
  onSubmit,
  placeholder,
  sendLabel,
  busy,
  maxLength,
}: {
  inputRef: React.RefObject<HTMLTextAreaElement>;
  value: string;
  onChange: (value: string) => void;
  /** Called with the trimmed text, never with an empty one. */
  onSubmit: (text: string) => void;
  placeholder: string;
  sendLabel: string;
  /** Nothing can be sent for now; the text can still be edited. */
  busy?: boolean;
  maxLength?: number;
}) => {
  const text = value.trim();
  const canSend = !busy && text.length > 0;

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    // At its least height the input reports the height of its text.
    input.style.setProperty('--chat-input-h', '0px');
    input.style.setProperty(
      '--chat-input-h',
      `${Math.min(input.scrollHeight, MAX_INPUT_HEIGHT)}px`
    );
  }, [inputRef, value]);

  const submit = () => {
    if (canSend) onSubmit(text);
  };

  return (
    <form
      // 40px high on one line, as the design system's input.
      className="flex items-end gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input py-[5px] pr-[5px] pl-12 focus-within:border-term-brand-default"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <textarea
        ref={inputRef}
        rows={1}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-(--chat-input-h) min-h-[28px] min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-0 py-[5px] font-term text-term-body-14 font-normal text-term-title-1 outline-none placeholder:text-term-text-sec"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // While an input method composes, Enter picks a candidate. Some
          // browsers report that only through the key code 229.
          if (
            event.key !== 'Enter' ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          ) {
            return;
          }
          event.preventDefault();
          submit();
        }}
      />
      <button
        type="submit"
        disabled={!canSend}
        className="h-[28px] shrink-0 cursor-pointer rounded-term-element border-0 bg-term-brand-default px-10 font-term text-term-body-14 font-bold text-term-title-1 outline-none hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40 disabled:hover:opacity-100"
      >
        {sendLabel}
      </button>
    </form>
  );
};
