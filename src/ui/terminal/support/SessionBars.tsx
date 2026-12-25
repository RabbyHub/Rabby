import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { noteClassName, wordClassName } from './classNames';

// What stands around a session instead of, or besides, the input: the
// choice to go on with it, the word that it is over, and who answers in it.

const key = 'page.terminal.support';
const barClassName =
  'flex shrink-0 flex-col gap-10 border-t border-solid border-term-line px-16 pt-12 pb-16';
const buttonClassName =
  'h-[40px] min-w-0 flex-1 cursor-pointer rounded-term-element px-12 font-term text-term-body-14 font-bold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-term-brand-default';
const primaryClassName = cn(
  buttonClassName,
  'border-0 bg-term-brand-default text-term-title-1 hover:brightness-110'
);
const secondaryClassName = cn(
  buttonClassName,
  'border border-solid border-term-brand-4 bg-transparent text-term-brand-default hover:bg-term-brand-1'
);

/**
 * Where the input would be, on coming back to the last session: the user
 * says whether this is the same matter still. Nothing is written in the
 * session until then.
 */
export const SessionChoice = ({
  focusRef,
  onContinue,
  onNew,
}: {
  /** Of the button the focus goes to. */
  focusRef: React.Ref<HTMLButtonElement>;
  onContinue: () => void;
  onNew: () => void;
}) => {
  const { t } = useTranslation();
  const askId = useId();
  return (
    <div role="group" aria-labelledby={askId} className={barClassName}>
      <p id={askId} className={cn(noteClassName, 'm-0')}>
        {t(`${key}.resume.ask`)}
      </p>
      <div className="flex gap-8">
        <button
          ref={focusRef}
          type="button"
          className={primaryClassName}
          onClick={onContinue}
        >
          {t(`${key}.resume.continue`)}
        </button>
        <button type="button" className={secondaryClassName} onClick={onNew}>
          {t(`${key}.history.new`)}
        </button>
      </div>
    </div>
  );
};

/** Where the input would be, in a session that is over: it is only read. */
export const SessionEnded = ({
  focusRef,
  onNew,
}: {
  focusRef: React.Ref<HTMLButtonElement>;
  onNew: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <div className={barClassName}>
      <p className={cn(noteClassName, 'm-0')}>{t(`${key}.desk.ended`)}</p>
      <div className="flex">
        <button
          ref={focusRef}
          type="button"
          className={primaryClassName}
          onClick={onNew}
        >
          {t(`${key}.history.new`)}
        </button>
      </div>
    </div>
  );
};

/**
 * Over a session the team took over: a person answers from here on, until
 * the session is ended. The team ends it when the matter is done, and the
 * user can too. Ending cannot be taken back, so it is asked once more.
 */
export const DeskStrip = ({ onEnd }: { onEnd: () => void }) => {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex min-h-[36px] shrink-0 flex-wrap items-center gap-x-12 gap-y-4 border-b border-solid border-term-line px-16 py-6 text-term-caption-1 font-normal text-term-text-body">
      {asking ? (
        <>
          <span role="alert" className="min-w-0 flex-1">
            {t(`${key}.desk.endAsk`)}
          </span>
          <button
            type="button"
            className={cn(wordClassName, 'text-term-red-default')}
            onClick={onEnd}
          >
            {t(`${key}.desk.endConfirm`)}
          </button>
          <button
            type="button"
            className={cn(wordClassName, 'text-term-text-foot')}
            onClick={() => setAsking(false)}
          >
            {t(`${key}.desk.endCancel`)}
          </button>
        </>
      ) : (
        <>
          <span className="flex min-w-0 flex-1 items-center gap-6">
            <span
              aria-hidden="true"
              className="h-6 w-6 shrink-0 rounded-full bg-term-green-default"
            />
            {t(`${key}.desk.active`)}
          </span>
          <button
            type="button"
            className={wordClassName}
            onClick={() => setAsking(true)}
          >
            {t(`${key}.desk.end`)}
          </button>
        </>
      )}
    </div>
  );
};
