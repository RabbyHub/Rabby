import React, { useId, useLayoutEffect, useRef, useState } from 'react';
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
  text?: string;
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
 * Where pictures are taken, one pasted alone is handed over, and is not
 * part of the text. Pasting anything else is left as it is.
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
  onComplete,
  hint,
  hintKeyLabel,
  onTakeHint,
  onDropHint,
  allowEmpty,
  onPasteImage,
}: {
  inputRef: React.RefObject<HTMLTextAreaElement>;
  value: string;
  onChange: (value: string) => void;
  /**
   * Called with the trimmed text, and with an empty one only where
   * `allowEmpty` is set.
   */
  onSubmit: (text: string) => void;
  placeholder: string;
  sendLabel: string;
  /** Nothing can be sent for now; the text can still be edited. */
  busy?: boolean;
  maxLength?: number;
  completions?: ChatCompletion[];
  completionsLabel?: string;
  /** Called with the key of the completion that was taken. */
  onComplete?: (key: string) => void;
  /** What could be said next. */
  hint?: string;
  /** What Tab does with the hint, in words. */
  hintKeyLabel?: string;
  onTakeHint?: () => void;
  onDropHint?: () => void;
  /** Something else goes with the message, which can do without a text. */
  allowEmpty?: boolean;
  onPasteImage?: (file: File) => void;
}) => {
  const text = value.trim();
  const canSend = !busy && (text.length > 0 || Boolean(allowEmpty));
  const listId = useId();
  const hintId = useId();
  const hinted = Boolean(hint && onTakeHint) && value.length === 0;
  // What an input method is composing is not the text yet.
  const [composing, setComposing] = useState(false);
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ list: '', index: -1 });

  const listed =
    onComplete && !composing && closedAt !== value
      ? completions
      : NO_COMPLETIONS;
  // The arrow keys start over when the list changes.
  const listKey = listed.map((item) => item.key).join('\n');
  const active = cursor.list === listKey ? cursor.index : -1;
  /** The one Tab takes. */
  const first = Math.max(active, 0);

  const complete = (index: number) => {
    if (!busy && listed[index]) onComplete?.(listed[index].key);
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
      // 40px high on one line, as the design system's input.
      className="relative flex items-end gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input py-[5px] pr-[5px] pl-12 focus-within:border-term-brand-default"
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
          className="absolute -inset-x-px bottom-full z-10 mb-6 flex flex-col gap-2 rounded-term-element border border-solid border-term-line-card-sm bg-term-bg-1 p-4"
        >
          {listed.map((item, index) => (
            <button
              key={item.key}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              aria-selected={index === active}
              tabIndex={-1}
              disabled={busy}
              className="flex min-h-[32px] w-full cursor-pointer items-center gap-8 rounded-[4px] border-0 bg-transparent px-8 py-6 text-left font-term text-term-caption-1 font-normal text-term-text-body outline-none hover:bg-term-card-bg-medium disabled:cursor-not-allowed disabled:opacity-50 aria-selected:bg-term-card-bg-medium"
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
              disabled={busy}
              aria-label={hintKeyLabel}
              title={hintKeyLabel}
              className={cn(
                keyClassName,
                'pointer-events-auto cursor-pointer bg-transparent outline-none hover:border-term-brand-disable hover:text-term-title-1 disabled:cursor-not-allowed'
              )}
              // The caret stays in the input.
              onMouseDown={(event) => event.preventDefault()}
              onClick={onTakeHint}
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
          aria-autocomplete={onComplete ? 'list' : undefined}
          aria-controls={listed.length > 0 ? listId : undefined}
          aria-activedescendant={
            active >= 0 ? `${listId}-${active}` : undefined
          }
          className="h-(--chat-input-h) min-h-[28px] min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-0 py-[5px] font-term text-term-body-14 font-normal text-term-title-1 outline-none placeholder:text-term-text-sec"
          onChange={(event) => onChange(event.target.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onPaste={(event) => {
            if (!onPasteImage) return;
            const { files } = event.clipboardData;
            const image = Array.from(files).find(({ type }) =>
              type.startsWith('image/')
            );
            // Copied text can come with a picture of itself: the text is
            // what was meant.
            if (!image || event.clipboardData.getData('text/plain')) return;
            event.preventDefault();
            onPasteImage(image);
          }}
          onKeyDown={(event) => {
            // While an input method composes, the keys are its own: Enter
            // picks a candidate. Some browsers report that only through the
            // key code 229.
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            const plain =
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey;
            if (listed.length > 0 && plain) {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                // Past either end is the input again, where Enter sends the
                // text as it was typed.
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
            if (hinted && plain) {
              if (event.key === 'Tab') {
                event.preventDefault();
                if (!busy) onTakeHint?.();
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
        className="h-[28px] shrink-0 cursor-pointer rounded-term-element border-0 bg-term-brand-default px-10 font-term text-term-body-14 font-bold text-term-title-1 outline-none hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40 disabled:hover:opacity-100"
      >
        {sendLabel}
      </button>
    </form>
  );
};
