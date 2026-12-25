import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { RcIconSendCC } from 'ui/assets/terminal';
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
  note,
  children,
}: {
  text?: string;
  /** Sent by the user: drawn on the right. */
  mine?: boolean;
  /** A line under the bubble, such as a sending state. */
  note?: React.ReactNode;
  /** Shown in the bubble under the text. */
  children?: React.ReactNode;
}) => (
  <div
    className={cn(
      // Sized by the conversation, however wide it is.
      'flex max-w-[80%] flex-col gap-4',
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
 * What happened to a conversation, said between its messages: it is nobody's
 * message, and is drawn as a line across.
 */
export const ChatEvent = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 self-center px-16 text-center text-term-caption-1 font-normal text-term-text-foot">
    {children}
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

/** A question the text being typed may be heading for. */
export type ChatCompletion = {
  key: string;
  text: string;
  /** The parts of the text that were typed, drawn stronger. */
  ranges?: [number, number][];
};

const NO_COMPLETIONS: ChatCompletion[] = [];

const keyClassName =
  'shrink-0 rounded-[4px] border border-solid border-term-line-card-sm px-4 font-term text-term-tag-label font-medium text-term-text-foot';

const Marked = ({ text, ranges = [] }: Omit<ChatCompletion, 'key'>) => {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <span key={start} className="font-medium text-term-title-1">
        {text.slice(start, end)}
      </span>
    );
    at = end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
};

/**
 * The input of a conversation, growing with its text up to five lines.
 * Enter sends and Shift+Enter breaks the line.
 *
 * Given completions, it lists them over itself. One is taken with a click,
 * with Tab, or with the arrow keys and Enter; Escape puts the list away
 * until the text changes. Enter alone still sends what was typed.
 *
 * Given a hint, it shows it while empty, where the placeholder was. Tab, or
 * a click on the key drawn after it, takes the hint; Escape drops it.
 *
 * Taking a completion or the hint sends nothing: its text becomes the text
 * of the input, to be changed or sent as any other.
 *
 * What is given as `leading` stands beside the input, before it, in the same
 * row: it is no part of the text, so it is not drawn inside the input.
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
  completions = NO_COMPLETIONS,
  completionsLabel,
  hint,
  hintKeyLabel,
  onDropHint,
  allowEmpty,
  leading,
}: {
  inputRef: Extract<
    React.ComponentPropsWithRef<'textarea'>['ref'],
    { readonly current: HTMLTextAreaElement | null }
  >;
  value: string;
  onChange: (value: string) => void;
  /**
   * Called with the trimmed text, and with an empty one only where
   * `allowEmpty` is set.
   */
  onSubmit: (text: string) => void;
  placeholder: string;
  /** The name of the send button, which is drawn as an icon. */
  sendLabel: string;
  /** Nothing can be sent for now; the text can still be edited. */
  busy?: boolean;
  maxLength?: number;
  completions?: ChatCompletion[];
  completionsLabel?: string;
  /** What could be said next. */
  hint?: string;
  /** What Tab does with the hint, in words. */
  hintKeyLabel?: string;
  onDropHint?: () => void;
  /** Something else goes with the message, which can do without a text. */
  allowEmpty?: boolean;
  /**
   * An action of the conversation's, such as attaching something. It is as
   * high as the input on one line, and stays at its foot as the input grows.
   */
  leading?: React.ReactNode;
}) => {
  const text = value.trim();
  const canSend = !busy && (text.length > 0 || Boolean(allowEmpty));
  const listId = useId();
  const hintId = useId();
  const hinted = Boolean(hint) && value.length === 0;
  // What an input method is composing is not the text yet.
  const [composing, setComposing] = useState(false);
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ list: '', index: -1 });

  const listed =
    !composing && closedAt !== value ? completions : NO_COMPLETIONS;
  // The arrow keys start over when the list changes.
  const listKey = listed.map((item) => item.key).join('\n');
  const active = cursor.list === listKey ? cursor.index : -1;
  /** The one Tab takes. */
  const first = Math.max(active, 0);

  /** Puts a text in the input, with the caret after it. */
  const fill = (taken: string) => {
    // The list does not come back for the text it gave.
    setClosedAt(taken);
    onChange(taken);
    inputRef.current?.focus({ preventScroll: true });
  };

  const complete = (index: number) => {
    if (listed[index]) fill(listed[index].text);
  };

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
      className="relative flex items-end gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {listed.length > 0 && (
        <div
          id={listId}
          role="listbox"
          aria-label={completionsLabel}
          className="absolute inset-x-0 bottom-full z-10 mb-6 flex flex-col gap-2 rounded-term-element border border-solid border-term-line-card-sm bg-term-bg-1 p-4"
        >
          {listed.map((item, index) => (
            <button
              key={item.key}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              aria-selected={index === active}
              tabIndex={-1}
              className="flex min-h-[32px] w-full cursor-pointer items-center gap-8 rounded-[4px] border-0 bg-transparent px-8 py-6 text-left font-term text-term-caption-1 font-normal text-term-text-body outline-none hover:bg-term-card-bg-medium aria-selected:bg-term-card-bg-medium"
              // The caret stays in the input.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => complete(index)}
            >
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <Marked text={item.text} ranges={item.ranges} />
              </span>
              {index === first && (
                <kbd aria-hidden="true" className={keyClassName}>
                  Tab
                </kbd>
              )}
            </button>
          ))}
        </div>
      )}
      {leading}
      {/* 40px high on one line, as the design system's input. */}
      <div className="flex min-w-0 flex-1 items-end gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input py-[5px] pr-[5px] pl-12 focus-within:border-term-brand-default">
        <div className="relative flex min-w-0 flex-1">
          {hinted && (
            <span className="pointer-events-none absolute inset-0 flex items-center gap-6">
              <span
                id={hintId}
                className="truncate font-term text-term-body-14 font-normal text-term-text-sec"
              >
                {hint}
              </span>
              <button
                type="button"
                tabIndex={-1}
                aria-label={hintKeyLabel}
                title={hintKeyLabel}
                className={cn(
                  keyClassName,
                  'pointer-events-auto cursor-pointer bg-transparent outline-none hover:border-term-brand-disable hover:text-term-title-1'
                )}
                // The caret stays in the input.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => hint && fill(hint)}
              >
                Tab
              </button>
            </span>
          )}
          <textarea
            ref={inputRef}
            rows={1}
            value={value}
            maxLength={maxLength}
            placeholder={hinted ? undefined : placeholder}
            aria-label={placeholder}
            aria-describedby={hinted ? hintId : undefined}
            aria-autocomplete={listed.length > 0 ? 'list' : undefined}
            aria-controls={listed.length > 0 ? listId : undefined}
            aria-activedescendant={
              active >= 0 ? `${listId}-${active}` : undefined
            }
            className="h-(--chat-input-h) min-h-[28px] min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-0 py-[5px] font-term text-term-body-14 font-normal text-term-title-1 outline-none placeholder:text-term-text-sec"
            onChange={(event) => onChange(event.target.value)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onKeyDown={(event) => {
              // While an input method composes, the keys are its own: Enter
              // picks a candidate. Some browsers report that only through
              // the key code 229.
              if (event.nativeEvent.isComposing || event.keyCode === 229) {
                return;
              }
              const plain =
                !event.altKey &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey;
              if (listed.length > 0 && plain) {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  // Past either end is the input again, where Enter sends
                  // the text as it was typed.
                  const next = active + (event.key === 'ArrowDown' ? 1 : -1);
                  setCursor({
                    list: listKey,
                    index:
                      next < -1
                        ? listed.length - 1
                        : next >= listed.length
                        ? -1
                        : next,
                  });
                  return;
                }
                if (event.key === 'Escape') {
                  // Closes the list, and nothing around the input.
                  event.preventDefault();
                  event.stopPropagation();
                  setClosedAt(value);
                  return;
                }
                if (
                  event.key === 'Tab' ||
                  (event.key === 'Enter' && active >= 0)
                ) {
                  event.preventDefault();
                  complete(event.key === 'Tab' ? first : active);
                  return;
                }
              }
              if (hint && hinted && plain) {
                if (event.key === 'Tab') {
                  event.preventDefault();
                  fill(hint);
                  return;
                }
                if (event.key === 'Escape' && onDropHint) {
                  // Drops the hint, and closes nothing around the input.
                  event.preventDefault();
                  event.stopPropagation();
                  onDropHint();
                  return;
                }
              }
              if (event.key !== 'Enter' || event.shiftKey) return;
              event.preventDefault();
              submit();
            }}
          />
        </div>
        <button
          type="submit"
          disabled={!canSend}
          aria-label={sendLabel}
          title={sendLabel}
          className="grid h-28 w-28 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-term-brand-default p-0 text-term-title-1 outline-none hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40 disabled:hover:opacity-100"
        >
          <RcIconSendCC className="h-16 w-16" />
        </button>
      </div>
    </form>
  );
};
