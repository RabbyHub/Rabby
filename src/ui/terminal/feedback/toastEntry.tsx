import React, { isValidElement, useEffect } from 'react';
import { message } from 'antd';
import type { MessageArgsProps as ArgsProps } from 'antd';
import { useTranslation } from 'react-i18next';
import { RcIconChatCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import type { SupportQuestion } from '../support/questions';
import { canOpenSupport, openSupport } from '../support/supportStore';
import { questionOf } from './asking';
import { showHint } from './hintLog';

/** Toasts that say how something went well, or still goes, have no entry. */
const TYPES = ['error', 'warning', 'info'] as const;
type AskableType = typeof TYPES[number];
type Show = typeof message.error;

/** Long enough to read the toast and reach for it. */
const LEAST_SECONDS = 6;

const ToastText = ({
  question,
  recorded,
  children,
}: {
  question: SupportQuestion;
  recorded: boolean;
  children: React.ReactNode;
}) => {
  const { t } = useTranslation();
  // Mounted for as long as the toast shows.
  useEffect(() => (recorded ? showHint(question) : undefined), [
    question,
    recorded,
  ]);
  const label = t('page.terminal.support.askAbout');
  return (
    <span className="inline-flex items-center gap-8">
      <span>{children}</span>
      {/* The whole toast takes the click. This is for the keyboard. */}
      <button
        type="button"
        aria-label={label}
        title={label}
        className="grid h-24 w-24 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent p-0 text-term-brand-default outline-none hover:bg-term-brand-2 focus-visible:outline-2 focus-visible:outline-term-brand-default"
      >
        <RcIconChatCC className="h-16 w-16" />
      </button>
    </span>
  );
};

let nextKey = 0;

const withEntry = (type: AskableType, args: ArgsProps): ArgsProps => {
  if (!canOpenSupport()) return args;
  const known = questionOf(args);
  const question = known ?? (type === 'info' ? 'unknownHint' : 'unknownError');
  const key = args.key ?? `terminal-ask-${nextKey++}`;
  return {
    ...args,
    key,
    className: cn('cursor-pointer', args.className),
    duration:
      args.duration === 0 ? 0 : Math.max(args.duration ?? 0, LEAST_SECONDS),
    pauseOnHover: true,
    content: (
      <ToastText
        question={question}
        recorded={Boolean(known) || type !== 'info'}
      >
        {args.content}
      </ToastText>
    ),
    onClick: (event) => {
      args.onClick?.(event);
      message.destroy(key);
      openSupport(question);
    },
  };
};

const isArgs = (content: Parameters<Show>[0]): content is ArgsProps =>
  typeof content === 'object' &&
  content !== null &&
  !isValidElement(content) &&
  'content' in content;

const isAskable = (type: ArgsProps['type']): type is AskableType =>
  TYPES.some((item) => item === type);

/**
 * Makes the errors, warnings and notices of antd's `message` lead to the
 * conversation: each can be clicked, and opens it with the question it
 * raises. It changes `message` for the whole page, so that shared code needs
 * no change; the extension's other pages have a `message` of their own.
 */
export const installToastEntries = () => {
  for (const type of TYPES) {
    const show = message[type];
    const showWithEntry: Show = (content, duration, onClose) =>
      show(
        withEntry(
          type,
          isArgs(content)
            ? content
            : {
                content,
                duration: typeof duration === 'number' ? duration : undefined,
                onClose: typeof duration === 'function' ? duration : onClose,
              }
        )
      );
    message[type] = showWithEntry;
  }
  const { open } = message;
  message.open = (args) =>
    open(isAskable(args.type) ? withEntry(args.type, args) : args);
};
