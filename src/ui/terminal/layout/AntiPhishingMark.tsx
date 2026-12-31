import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import browser from 'webextension-polyfill';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';
import {
  ANTI_PHISHING_MARK_PHRASE_MAX_LENGTH,
  AntiPhishingMark as Mark,
  isValidAntiPhishingMark,
} from '@/utils/antiPhishingMark';
import { isManifestV3 } from '@/utils/env';

/**
 * The shapes, in the order of the stored index
 * (ANTI_PHISHING_MARK_SHAPE_COUNT of them): never reorder them, or saved marks
 * change. SHAPE_ORDER is the order they are offered in.
 *
 * `draw` is the design's picker shape, centered in a 32px box. `mark` is the
 * design's own drawing for the mark, in a 16px box; the shapes it has none for
 * use `draw`, scaled down to the same size.
 */
const SHAPES: {
  labelKey: string;
  draw: React.ReactElement;
  mark?: React.ReactElement;
}[] = [
  {
    labelKey: 'page.terminal.mark.shapes.pentagon',
    mark: (
      <path d="M8.31318 3.1128L12.8037 6.78104C12.977 6.92262 13.0442 7.16469 12.9703 7.38157L11.1772 12.6456C11.1048 12.8581 10.9127 13 10.6974 13H5.30261C5.08728 13 4.89523 12.8581 4.82284 12.6456L3.02968 7.38157C2.95581 7.16469 3.02296 6.92259 3.19627 6.78104L7.68681 3.1128C7.87094 2.9624 8.12906 2.9624 8.31318 3.1128Z" />
    ),
    draw: (
      <path d="M15.4122 9.42705C15.7627 9.17241 16.2373 9.17241 16.5878 9.42705L22.0696 13.4098C22.4201 13.6645 22.5668 14.1158 22.4329 14.5279L20.339 20.9721C20.2051 21.3842 19.8212 21.6631 19.388 21.6631H12.612C12.1788 21.6631 11.7949 21.3842 11.661 20.9721L9.56712 14.5279C9.43324 14.1158 9.5799 13.6645 9.93039 13.4098L15.4122 9.42705Z" />
    ),
  },
  {
    labelKey: 'page.terminal.mark.shapes.diamond',
    draw: (
      <path d="M15.2929 9.70711C15.6834 9.31658 16.3166 9.31658 16.7071 9.70711L22.2929 15.2929C22.6834 15.6834 22.6834 16.3166 22.2929 16.7071L16.7071 22.2929C16.3166 22.6834 15.6834 22.6834 15.2929 22.2929L9.70711 16.7071C9.31658 16.3166 9.31658 15.6834 9.70711 15.2929L15.2929 9.70711Z" />
    ),
  },
  {
    labelKey: 'page.terminal.mark.shapes.circle',
    draw: <circle cx="16" cy="16" r="6" />,
  },
  {
    labelKey: 'page.terminal.mark.shapes.triangle',
    draw: (
      <path d="M15.0762 11.6C15.4868 10.8889 16.5132 10.8889 16.9238 11.6L22.0044 20.4C22.415 21.1111 21.9018 22 21.0807 22H10.9193C10.0982 22 9.585 21.1111 9.99556 20.4L15.0762 11.6Z" />
    ),
  },
  {
    labelKey: 'page.terminal.mark.shapes.square',
    draw: <rect x="10" y="10" width="12" height="12" rx="2" />,
  },
  {
    labelKey: 'page.terminal.mark.shapes.star',
    draw: (
      <path d="M15.5245 9.46352C15.6741 9.00287 16.3259 9.00287 16.4755 9.46353L17.6839 13.1824C17.7508 13.3884 17.9428 13.5279 18.1594 13.5279H22.0696C22.554 13.5279 22.7554 14.1477 22.3635 14.4324L19.2001 16.7307C19.0248 16.8581 18.9515 17.0838 19.0184 17.2898L20.2268 21.0086C20.3764 21.4693 19.8492 21.8523 19.4573 21.5676L16.2939 19.2693C16.1186 19.1419 15.8814 19.1419 15.7061 19.2693L12.5427 21.5676C12.1508 21.8523 11.6236 21.4693 11.7732 21.0086L12.9816 17.2898C13.0485 17.0838 12.9752 16.8581 12.7999 16.7307L9.6365 14.4324C9.24464 14.1477 9.44603 13.5279 9.93039 13.5279H13.8406C14.0572 13.5279 14.2492 13.3884 14.3161 13.1824L15.5245 9.46352Z" />
    ),
  },
];
const SHAPE_ORDER = [1, 3, 2, 0, 4, 5];

/**
 * The colors, in the order of the stored index
 * (ANTI_PHISHING_MARK_TONE_COUNT of them): never reorder them either. Red is
 * left out because it means an error. `edge` is the border of the color's
 * square in the picker.
 */
const TONES = [
  {
    labelKey: 'page.terminal.mark.tones.purple',
    color: '#997bf2',
    edge: '#694ac7',
  },
  {
    labelKey: 'page.terminal.mark.tones.blue',
    color: '#389bff',
    edge: '#1d5ea1',
  },
  {
    labelKey: 'page.terminal.mark.tones.green',
    color: 'var(--term-green-default)',
    edge: '#258c35',
  },
  {
    labelKey: 'page.terminal.mark.tones.orange',
    color: 'var(--term-orange-default)',
    edge: '#ae6c07',
  },
  {
    labelKey: 'page.terminal.mark.tones.pink',
    color: '#f27bd8',
    edge: '#ac3d94',
  },
  {
    labelKey: 'page.terminal.mark.tones.teal',
    color: '#5adbd5',
    edge: '#279a95',
  },
];

/** Sets --mark-tone and --mark-edge, which the classes below read. */
const toneStyle = (tone: number) =>
  ({
    '--mark-tone': TONES[tone].color,
    '--mark-edge': TONES[tone].edge,
  } as React.CSSProperties);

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

const markClassName = (mark: Mark) =>
  cn(
    'inline-flex h-[26px] items-center gap-4 rounded-[16px] border border-solid border-(--mark-tone)/40 bg-(--mark-tone)/12 text-term-caption-1 font-medium whitespace-nowrap text-(--mark-tone)',
    // Without a phrase, the shape sits in a circle.
    mark.phrase ? 'px-8' : 'px-4'
  );

const MarkContent = ({ mark }: { mark: Mark }) => {
  const shape = SHAPES[mark.shape];
  return (
    <>
      <svg
        viewBox={shape.mark ? '0 0 16 16' : '5.6 5.6 20.8 20.8'}
        fill="currentColor"
        aria-hidden="true"
        className="h-[16px] w-[16px] shrink-0"
      >
        {shape.mark ?? shape.draw}
      </svg>
      {mark.phrase && (
        <span translate="no" className="min-w-0 truncate">
          {mark.phrase}
        </span>
      )}
    </>
  );
};

const choiceClassName = (pressed: boolean) =>
  cn(
    'grid h-[32px] w-[32px] cursor-pointer place-items-center rounded-[6px] border border-solid p-0 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-term-brand-default',
    pressed
      ? 'border-term-brand-disable bg-term-brand-1 text-term-text-body'
      : 'border-transparent bg-term-card-bg-large text-term-text-sec hover:bg-term-card-bg-small hover:text-term-text-foot'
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
 *   the mark and changes it. Every change is saved at once, and the header
 *   shows it once it is. The popover closes when the pointer leaves it, but
 *   not while the user types in it or moves through it with the keyboard.
 */
export const AntiPhishingMarkButton = () => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const mark = useSyncExternalStore(subscribeMark, readMark);
  const [draft, setDraft] = useState<Mark | null>(null);
  const [open, setOpen] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [showNote, setShowNote] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const lastSaveRef = useRef(0);
  // Set when focus goes back to the mark on closing, so that focus does not
  // open the popover again.
  const refocusingRef = useRef(false);
  const panelId = useId();
  const titleId = useId();
  const phraseId = useId();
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
      // Escape first cancels an input method's composition.
      if (event.key !== 'Escape' || event.isComposing) return;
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
    setDraft(mark);
    setSaveFailed(false);
    setShowNote(false);
    setOpen(true);
  };

  const closePopover = () => {
    window.clearTimeout(closeTimerRef.current);
    setOpen(false);
  };

  /** Resolves to whether the mark was saved. */
  const save = async (value: Mark) => {
    const next = { ...value, phrase: value.phrase.trim() };
    if (!isValidAntiPhishingMark(next)) return false;
    lastSaveRef.current += 1;
    const id = lastSaveRef.current;
    let saved = false;
    try {
      await wallet.setAntiPhishingMark(next);
      setMark(next);
      saved = true;
    } catch {
      // The header keeps the mark that is stored.
    }
    // Only the last change says whether what the popover shows is saved.
    if (id === lastSaveRef.current) setSaveFailed(!saved);
    return saved;
  };

  const change = (next: Mark) => {
    setDraft(next);
    save(next);
  };

  const title = t('page.terminal.mark.title');
  const preview = draft && { ...draft, phrase: draft.phrase.trim() };

  return (
    <div
      ref={rootRef}
      className="relative flex shrink-0"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') openPopover();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'touch') return;
        // A field being typed in and a control reached with the keyboard match
        // :focus-visible; a button that was only clicked does not.
        if (rootRef.current?.querySelector(':focus-visible')) return;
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
          markClassName(mark),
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
        <MarkContent mark={mark} />
      </button>

      {showNote && !open && (
        <p
          role="status"
          className="absolute top-[calc(100%+4px)] left-0 z-[80] m-0 w-[240px] rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-pop px-12 py-8 text-term-caption-1 font-medium text-term-text-body shadow-term-pop"
        >
          {t('page.terminal.mark.openFromToolbar')}
        </p>
      )}

      {open && draft && preview && (
        <section
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          // Takes the focus of a click between the controls, which would
          // otherwise leave the popover and close it.
          tabIndex={-1}
          // The 4px gap above is crossed within the close delay.
          className="absolute top-[calc(100%+4px)] left-0 z-[80] w-max max-w-[calc(100vw-16px)] rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-pop p-16 shadow-term-pop outline-none"
          onFocus={() => window.clearTimeout(closeTimerRef.current)}
        >
          <form
            className="flex flex-col gap-20"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!(await save(draft))) return;
              closePopover();
              refocusingRef.current = true;
              triggerRef.current?.focus();
            }}
          >
            <header className="flex items-center gap-20">
              {/* Fonts and languages differ in width: the text takes what it
                  needs up to 180px, or what the rows below leave, then wraps. */}
              <div className="flex min-w-[139px] flex-1 flex-col gap-4 *:max-w-[180px]">
                <h2
                  id={titleId}
                  className="m-0 text-term-caption-2 font-bold text-term-title-1"
                >
                  {title}
                </h2>
                <p className="m-0 text-term-caption-1 font-normal text-term-text-body">
                  {t('page.terminal.mark.description')}
                </p>
              </div>
              {/* The mark as it is being changed. */}
              <div
                aria-hidden="true"
                style={toneStyle(draft.tone)}
                className="box-border flex h-[44px] w-[128px] shrink-0 items-center justify-center rounded-[6px] border border-dashed border-term-line-card-sm bg-term-card-bg-large px-4"
              >
                <span
                  className={cn(markClassName(preview), 'box-border min-w-0')}
                >
                  <MarkContent mark={preview} />
                </span>
              </div>
            </header>

            <div className="grid grid-cols-[minmax(63px,auto)_212px] items-center gap-x-12 gap-y-8 text-term-caption-1 font-normal whitespace-nowrap text-term-text-foot">
              <label htmlFor={phraseId}>{t('page.terminal.mark.phrase')}</label>
              <input
                id={phraseId}
                type="text"
                name="phrase"
                value={draft.phrase}
                maxLength={ANTI_PHISHING_MARK_PHRASE_MAX_LENGTH}
                autoComplete="off"
                spellCheck={false}
                placeholder={t('page.terminal.mark.phrasePlaceholder', {
                  count: ANTI_PHISHING_MARK_PHRASE_MAX_LENGTH,
                })}
                className="box-border h-[34px] w-full rounded-[6px] border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 font-term text-term-caption-1 font-medium text-term-title-1 outline-none placeholder:text-term-text-info focus:border-term-brand-default"
                onChange={(event) => {
                  const next = { ...draft, phrase: event.target.value };
                  // While an input method composes, the field holds what was
                  // typed (pinyin, say), not the phrase yet.
                  if ((event.nativeEvent as InputEvent).isComposing) {
                    setDraft(next);
                  } else {
                    change(next);
                  }
                }}
                onCompositionEnd={(event) =>
                  change({ ...draft, phrase: event.currentTarget.value })
                }
              />

              <span id={shapeLabelId}>{t('page.terminal.mark.shape')}</span>
              <div
                role="group"
                aria-labelledby={shapeLabelId}
                className="flex gap-4"
              >
                {SHAPE_ORDER.map((index) => (
                  <button
                    key={index}
                    type="button"
                    aria-pressed={draft.shape === index}
                    aria-label={t(SHAPES[index].labelKey)}
                    title={t(SHAPES[index].labelKey)}
                    className={choiceClassName(draft.shape === index)}
                    onClick={() => change({ ...draft, shape: index })}
                  >
                    <svg
                      viewBox="8 8 16 16"
                      fill="currentColor"
                      aria-hidden="true"
                      className="h-[16px] w-[16px]"
                    >
                      {SHAPES[index].draw}
                    </svg>
                  </button>
                ))}
              </div>

              <span id={toneLabelId}>{t('page.terminal.mark.tone')}</span>
              <div
                role="group"
                aria-labelledby={toneLabelId}
                className="flex gap-4"
              >
                {TONES.map((tone, index) => (
                  <button
                    key={tone.labelKey}
                    type="button"
                    aria-pressed={draft.tone === index}
                    aria-label={t(tone.labelKey)}
                    title={t(tone.labelKey)}
                    className={choiceClassName(draft.tone === index)}
                    onClick={() => change({ ...draft, tone: index })}
                  >
                    <span
                      style={toneStyle(index)}
                      className="box-border h-[16px] w-[16px] rounded-[3px] border border-solid border-(--mark-edge) bg-(--mark-tone)"
                    />
                  </button>
                ))}
              </div>
            </div>

            {saveFailed && (
              <p
                role="alert"
                className="m-0 w-0 min-w-full text-term-caption-1 font-medium text-term-red-default"
              >
                {t('page.terminal.mark.saveFailed')}
              </p>
            )}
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
      className={cn(markClassName(mark), className)}
    >
      <MarkContent mark={mark} />
    </span>
  );
};
