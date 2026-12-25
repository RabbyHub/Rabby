import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import browser from 'webextension-polyfill';
import { ReactComponent as RcIconClose } from 'ui/assets/close-16-cc.svg';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';
import {
  ANTI_PHISHING_MARK_PHRASE_MAX_LENGTH,
  AntiPhishingMark as Mark,
  isValidAntiPhishingMark,
} from '@/utils/antiPhishingMark';
import { isManifestV3 } from '@/utils/env';

const ROUNDED_CORNERS = {
  stroke: 'currentColor',
  strokeWidth: 1.2,
  strokeLinejoin: 'round',
} as const;

/**
 * The shapes, in the order of the stored index
 * (ANTI_PHISHING_MARK_SHAPE_COUNT of them). Each is about 10px across in a
 * 16px box, like the design's pentagon, which comes first.
 */
const SHAPES = [
  {
    labelKey: 'page.terminal.mark.shapes.pentagon',
    draw: (
      <path d="M8.31318 3.1128L12.8037 6.78104C12.977 6.92262 13.0442 7.16469 12.9703 7.38157L11.1772 12.6456C11.1048 12.8581 10.9127 13 10.6974 13H5.30261C5.08728 13 4.89523 12.8581 4.82284 12.6456L3.02968 7.38157C2.95581 7.16469 3.02296 6.92259 3.19627 6.78104L7.68681 3.1128C7.87094 2.9624 8.12906 2.9624 8.31318 3.1128Z" />
    ),
  },
  {
    labelKey: 'page.terminal.mark.shapes.diamond',
    draw: <path d="M8 3.2 12.8 8 8 12.8 3.2 8Z" {...ROUNDED_CORNERS} />,
  },
  {
    labelKey: 'page.terminal.mark.shapes.circle',
    draw: <circle cx="8" cy="8" r="5" />,
  },
  {
    labelKey: 'page.terminal.mark.shapes.triangle',
    draw: <path d="M8 3.7 12.6 12.2H3.4Z" {...ROUNDED_CORNERS} />,
  },
  {
    labelKey: 'page.terminal.mark.shapes.square',
    draw: <rect x="3.25" y="3.25" width="9.5" height="9.5" rx="2" />,
  },
  {
    labelKey: 'page.terminal.mark.shapes.star',
    draw: (
      <path
        d="M8 3.15 9.44 6.47 13.04 6.81 10.33 9.21 11.12 12.74 8 10.9 4.88 12.74 5.67 9.21 2.96 6.81 6.56 6.47Z"
        {...ROUNDED_CORNERS}
        strokeWidth={0.8}
      />
    ),
  },
];

/**
 * The colors, in the order of the stored index
 * (ANTI_PHISHING_MARK_TONE_COUNT of them). They are the user's choice, not
 * theme colors: the first is the design's mark, three are the design
 * system's status hues, and red is left out because it means an error.
 */
const TONES = [
  { labelKey: 'page.terminal.mark.tones.purple', color: '#997bf2' },
  {
    labelKey: 'page.terminal.mark.tones.blue',
    color: 'var(--term-blue-default)',
  },
  {
    labelKey: 'page.terminal.mark.tones.green',
    color: 'var(--term-green-default)',
  },
  {
    labelKey: 'page.terminal.mark.tones.orange',
    color: 'var(--term-orange-default)',
  },
  { labelKey: 'page.terminal.mark.tones.pink', color: '#ef6fae' },
  { labelKey: 'page.terminal.mark.tones.teal', color: '#2ec4c4' },
];

/** Sets --mark-tone, which the mark's classes read. */
const toneStyle = (tone: number) =>
  ({ '--mark-tone': TONES[tone].color } as React.CSSProperties);

/** Time to cross from the mark to the popover before it closes. */
const HOVER_CLOSE_DELAY_MS = 180;
/** How long the note shows when the toolbar popup cannot be opened. */
const NOTE_DURATION_MS = 5000;

/**
 * Opens Rabby's toolbar popup. Called from the click itself: Firefox opens
 * the popup only from a user action. Resolves to false where the browser
 * does not let an extension page open it.
 */
const openToolbarPopup = async () => {
  const action = isManifestV3 ? browser.action : browser.browserAction;
  if (typeof action?.openPopup !== 'function') return false;
  try {
    await action.openPopup();
    return true;
  } catch {
    return false;
  }
};

const MarkShape = ({
  shape,
  className,
}: {
  shape: number;
  className?: string;
}) => (
  <svg
    viewBox="0 0 16 16"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    {SHAPES[shape].draw}
  </svg>
);

const markClassName = (mark: Mark, size: 'sm' | 'lg') =>
  cn(
    'inline-flex items-center border border-solid border-(--mark-tone)/40 bg-(--mark-tone)/12 font-medium whitespace-nowrap text-(--mark-tone)',
    size === 'sm'
      ? 'h-[26px] gap-4 rounded-[16px] text-term-caption-1'
      : 'h-[36px] gap-6 rounded-[18px] text-term-body-16',
    // Without a phrase, the shape sits in a circle.
    size === 'sm'
      ? mark.phrase
        ? 'px-8'
        : 'px-4'
      : mark.phrase
      ? 'px-14'
      : 'px-[7px]'
  );

const MarkContent = ({ mark, size }: { mark: Mark; size: 'sm' | 'lg' }) => (
  <>
    <MarkShape
      shape={mark.shape}
      className={
        size === 'sm'
          ? 'h-[16px] w-[16px] shrink-0'
          : 'h-[20px] w-[20px] shrink-0'
      }
    />
    {mark.phrase && <span translate="no">{mark.phrase}</span>}
  </>
);

const isSameMark = (a: Mark, b: Mark) =>
  a.phrase === b.phrase && a.shape === b.shape && a.tone === b.tone;

const choiceClassName = (pressed: boolean) =>
  cn(
    'grid h-[40px] cursor-pointer place-items-center rounded-term-element border border-solid outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-term-brand-default',
    pressed
      ? 'border-term-brand-disable bg-term-brand-1'
      : 'border-term-line-card-sm bg-term-card-bg-small hover:border-term-brand-disable'
  );

// The mark as the header last read or saved it. Everything on the page that
// shows the mark reads it from here, so two places never show different ones.
let shownMark: Mark | null = null;
const markListeners = new Set<() => void>();
const subscribeMark = (listener: () => void) => {
  markListeners.add(listener);
  return () => {
    markListeners.delete(listener);
  };
};
const readMark = () => shownMark;
const setMark = (mark: Mark) => {
  shownMark = mark;
  markListeners.forEach((listener) => listener());
};

/**
 * The user's anti-phishing mark, in the header.
 *
 * - A click opens Rabby's own toolbar popup, which a website cannot
 *   imitate: a page whose mark does not open it is not Rabby.
 * - Hovering the mark, or reaching it with Tab, opens a popover that explains
 *   the mark and changes it. Each opening starts from the saved mark; a
 *   change is kept only when saved. Working in the popover holds it open
 *   until it is closed, saved or clicked away from.
 */
export const AntiPhishingMarkButton = () => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const mark = useSyncExternalStore(subscribeMark, readMark);
  const [draft, setDraft] = useState<Mark | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [showNote, setShowNote] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);
  // Set by working in the popover: leaving it with the pointer no longer
  // closes it.
  const heldRef = useRef(false);
  // Set when focus goes back to the mark on closing, so that focus does not
  // open the popover again.
  const refocusingRef = useRef(false);
  const panelId = useId();
  const titleId = useId();
  const shapeLabelId = useId();
  const toneLabelId = useId();

  useEffect(() => {
    let current = true;
    wallet
      .getAntiPhishingMark()
      .then((value) => {
        if (current) setMark(value);
      })
      .catch(() => {
        // Without a mark there is nothing to show.
      });
    return () => {
      current = false;
    };
  }, [wallet]);

  useEffect(() => () => window.clearTimeout(closeTimerRef.current), []);

  useEffect(() => {
    if (!showNote) return;
    const timer = setTimeout(() => setShowNote(false), NOTE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [showNote]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const focusInside = rootRef.current?.contains(document.activeElement);
      setOpen(false);
      if (focusInside) {
        refocusingRef.current = true;
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!mark) return null;

  const openPopover = () => {
    window.clearTimeout(closeTimerRef.current);
    if (open) return;
    heldRef.current = false;
    setDraft(mark);
    setSaveFailed(false);
    setShowNote(false);
    setOpen(true);
  };

  const closePopover = () => {
    window.clearTimeout(closeTimerRef.current);
    setOpen(false);
  };

  const closeAndRefocus = () => {
    closePopover();
    refocusingRef.current = true;
    triggerRef.current?.focus();
  };

  const next = draft && { ...draft, phrase: draft.phrase.trim() };
  const canSave =
    !!next &&
    isValidAntiPhishingMark(next) &&
    !isSameMark(next, mark) &&
    !saving;

  const save = async () => {
    if (!next || !canSave) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await wallet.setAntiPhishingMark(next);
      setMark(next);
      closeAndRefocus();
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const title = t('page.terminal.mark.title');

  return (
    <div
      ref={rootRef}
      className="relative flex shrink-0"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') openPopover();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'touch' || heldRef.current) return;
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = window.setTimeout(
          () => setOpen(false),
          HOVER_CLOSE_DELAY_MS
        );
      }}
      onBlur={(event) => {
        // Focus left the mark and the popover, or the window.
        if (!rootRef.current?.contains(event.relatedTarget as Node)) {
          closePopover();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={mark.phrase ? `${title}: ${mark.phrase}` : title}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        style={toneStyle(mark.tone)}
        className={cn(
          markClassName(mark, 'sm'),
          'cursor-pointer outline-none hover:border-(--mark-tone)/70 hover:bg-(--mark-tone)/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--mark-tone) aria-expanded:border-(--mark-tone)/70 aria-expanded:bg-(--mark-tone)/20'
        )}
        onFocus={(event) => {
          if (refocusingRef.current) {
            refocusingRef.current = false;
            return;
          }
          // Tab opens the popover as hovering does; a click's focus does not.
          if (event.currentTarget.matches(':focus-visible')) openPopover();
        }}
        onClick={async () => {
          closePopover();
          setShowNote(!(await openToolbarPopup()));
        }}
      >
        <MarkContent mark={mark} size="sm" />
      </button>

      {showNote && !open && (
        <p
          role="status"
          className="absolute top-[calc(100%+8px)] left-0 z-[80] m-0 w-[240px] rounded-term-element border border-solid border-term-line-card-sm bg-term-bg-1 px-12 py-8 text-term-caption-1 font-medium text-term-text-body"
        >
          {t('page.terminal.mark.openFromToolbar')}
        </p>
      )}

      {open && draft && next && (
        <section
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          style={toneStyle(draft.tone)}
          // The 8px gap above is crossed within the close delay.
          className="absolute top-[calc(100%+8px)] left-0 z-[80] w-[340px] max-w-[calc(100vw-16px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1"
          onPointerDown={() => {
            heldRef.current = true;
          }}
          onFocus={() => {
            heldRef.current = true;
            window.clearTimeout(closeTimerRef.current);
          }}
        >
          <form
            className="flex flex-col gap-16 bg-term-card-bg-medium p-16"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <header className="flex items-start gap-8">
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                <h2
                  id={titleId}
                  className="m-0 text-term-body-16 font-bold text-term-title-1"
                >
                  {title}
                </h2>
                <p className="m-0 text-term-caption-1 font-medium text-term-text-foot">
                  {t('page.terminal.mark.description')}
                </p>
              </div>
              <button
                type="button"
                aria-label={t('page.terminal.mark.close')}
                className="-mt-2 -mr-4 grid h-[24px] w-[24px] shrink-0 cursor-pointer place-items-center rounded-term-element text-term-text-foot outline-none hover:bg-term-card-bg-small hover:text-term-text-body focus-visible:outline-2 focus-visible:outline-term-brand-default"
                onClick={closeAndRefocus}
              >
                <RcIconClose className="h-[14px] w-[14px]" />
              </button>
            </header>

            {/* The draft, as the header will show it once saved. */}
            <div className="grid min-h-[76px] place-items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large">
              <span aria-hidden="true" className={markClassName(next, 'lg')}>
                <MarkContent mark={next} size="lg" />
              </span>
            </div>

            <label className="flex flex-col gap-8">
              <span className="text-term-caption-1 font-medium text-term-text-foot">
                {t('page.terminal.mark.phrase')}
              </span>
              <input
                type="text"
                name="phrase"
                value={draft.phrase}
                maxLength={ANTI_PHISHING_MARK_PHRASE_MAX_LENGTH}
                autoComplete="off"
                spellCheck={false}
                placeholder={t('page.terminal.mark.phrasePlaceholder', {
                  count: ANTI_PHISHING_MARK_PHRASE_MAX_LENGTH,
                })}
                className="box-border h-[44px] w-full rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 font-term text-term-body-14 font-medium text-term-title-1 outline-none placeholder:text-term-text-info focus:border-term-brand-default"
                onChange={(event) =>
                  setDraft({ ...draft, phrase: event.target.value })
                }
              />
            </label>

            <div
              role="group"
              aria-labelledby={shapeLabelId}
              className="flex flex-col gap-8"
            >
              <span
                id={shapeLabelId}
                className="text-term-caption-1 font-medium text-term-text-foot"
              >
                {t('page.terminal.mark.shape')}
              </span>
              <div className="grid grid-cols-6 gap-8">
                {SHAPES.map((shape, index) => (
                  <button
                    key={shape.labelKey}
                    type="button"
                    aria-pressed={draft.shape === index}
                    aria-label={t(shape.labelKey)}
                    title={t(shape.labelKey)}
                    className={cn(
                      choiceClassName(draft.shape === index),
                      'text-(--mark-tone)'
                    )}
                    onClick={() => setDraft({ ...draft, shape: index })}
                  >
                    <MarkShape shape={index} className="h-[18px] w-[18px]" />
                  </button>
                ))}
              </div>
            </div>

            <div
              role="group"
              aria-labelledby={toneLabelId}
              className="flex flex-col gap-8"
            >
              <span
                id={toneLabelId}
                className="text-term-caption-1 font-medium text-term-text-foot"
              >
                {t('page.terminal.mark.tone')}
              </span>
              <div className="grid grid-cols-6 gap-8">
                {TONES.map((tone, index) => (
                  <button
                    key={tone.labelKey}
                    type="button"
                    aria-pressed={draft.tone === index}
                    aria-label={t(tone.labelKey)}
                    title={t(tone.labelKey)}
                    className={choiceClassName(draft.tone === index)}
                    onClick={() => setDraft({ ...draft, tone: index })}
                  >
                    <span
                      style={toneStyle(index)}
                      className="h-[16px] w-[16px] rounded-full bg-(--mark-tone)"
                    />
                  </button>
                ))}
              </div>
            </div>

            {saveFailed && (
              <p
                role="alert"
                className="m-0 text-term-caption-1 font-medium text-term-red-default"
              >
                {t('page.terminal.mark.saveFailed')}
              </p>
            )}

            <button
              type="submit"
              disabled={!canSave}
              className="h-[44px] cursor-pointer rounded-term-element border-0 bg-term-brand-default font-term text-term-body-16 font-bold text-term-title-1 outline-none hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-text-body disabled:hover:opacity-100"
            >
              {t('page.terminal.mark.save')}
            </button>
          </form>
        </section>
      )}
    </div>
  );
};

/**
 * The mark as the header shows it, read-only: for a surface of the terminal
 * that speaks for Rabby, such as the conversation with the team.
 */
export const AntiPhishingMarkBadge = ({
  className,
}: {
  className?: string;
}) => {
  const { t } = useTranslation();
  const mark = useSyncExternalStore(subscribeMark, readMark);

  if (!mark) return null;

  const title = t('page.terminal.mark.title');

  return (
    <span
      role="img"
      aria-label={mark.phrase ? `${title}: ${mark.phrase}` : title}
      title={title}
      style={toneStyle(mark.tone)}
      className={cn(markClassName(mark, 'sm'), className)}
    >
      <MarkContent mark={mark} size="sm" />
    </span>
  );
};
