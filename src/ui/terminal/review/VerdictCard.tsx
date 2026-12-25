import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { ValuePlaceholder } from '../components/ValuePlaceholder';
import type { ParsedSigningState } from '../pages/Security/Signatures/actions/useParsedSigningAction';
import { verdictOf } from './reviewChecks';
import type { ReviewCheck, ReviewCheckLevel } from './reviewChecks';
import type { ReviewResult } from './useReviewChecks';

const key = 'page.terminal.review';

const LEVELS: Record<
  ReviewCheckLevel,
  { mark: string; icon: string; path: string }
> = {
  ok: {
    mark: 'bg-term-green-bg-1 text-term-green-default',
    icon: 'text-term-green-default',
    path: 'm3.5 8.5 3 3 6-7',
  },
  warn: {
    mark: 'bg-term-orange-bg-1 text-term-orange-default',
    icon: 'text-term-orange-default',
    path: 'M8 3.5V9M8 12.2v.3',
  },
  danger: {
    mark: 'bg-term-red-bg-1 text-term-red-default',
    icon: 'text-term-red-default',
    path: 'm4.5 4.5 7 7m0-7-7 7',
  },
  unknown: {
    mark: 'bg-term-card-bg-small text-term-text-foot',
    icon: 'text-term-text-foot',
    path: 'M4 8h8',
  },
};

const LevelGlyph = ({ level }: { level: ReviewCheckLevel }) => (
  <svg
    viewBox="0 0 16 16"
    className="h-16 w-16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={LEVELS[level].path} />
  </svg>
);

/** The mark in front of a check, on the card and under an answer. */
export const LevelMark = ({ level }: { level: ReviewCheckLevel }) => {
  const { t } = useTranslation();
  return (
    <span
      role="img"
      aria-label={t(`${key}.level.${level}`)}
      className={cn('mt-1', LEVELS[level].icon)}
    >
      <LevelGlyph level={level} />
    </span>
  );
};

const cardClassName =
  'overflow-hidden rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large';
const rowClassName =
  'grid grid-cols-[16px_104px_minmax(0,1fr)] items-start gap-x-8 border-t border-solid border-term-line px-16 py-10 text-term-body-14 font-normal';
const footClassName = 'text-term-caption-1 font-normal text-term-text-foot';
const wordClassName =
  'cursor-pointer border-0 bg-transparent p-0 font-term text-term-caption-1 font-medium text-term-blue-default outline-none hover:underline focus-visible:underline';

const Checking = () => {
  const { t } = useTranslation();
  return (
    <section className={cardClassName}>
      <div className="flex items-center gap-10 px-16 py-12">
        <ValuePlaceholder className="h-28 w-28 shrink-0" />
        <p
          role="status"
          className="m-0 text-term-body-14 font-medium text-term-text-body"
        >
          {t(`${key}.reviewing`)}
        </p>
      </div>
      {/* As tall as the rows to come, so the card does not jump. */}
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} aria-hidden="true" className={rowClassName}>
          <span className="h-18" />
          <ValuePlaceholder className="my-2 h-14" />
          <ValuePlaceholder className="my-2 h-14 w-[60%]" />
        </div>
      ))}
    </section>
  );
};

/** The result of the checks: the verdict, each check, and their basis. */
export const VerdictCard = ({
  result,
  checks,
  parsed,
  notice,
  onRetry,
}: {
  result: ReviewResult;
  /**
   * The result's checks and the wallet's own policy, which is known even
   * when nothing was checked.
   */
  checks: ReviewCheck[];
  parsed: ParsedSigningState;
  /** Says that the checks are a stand-in's. */
  notice?: string;
  onRetry: () => void;
}) => {
  const { t } = useTranslation();
  const [rawShown, setRawShown] = useState(false);

  if (result.status === 'checking') return <Checking />;

  const checked = result.status === 'checked';
  const level = verdictOf(checks, checked);

  // What was checked, as the wallet read it. It is shown here and sent
  // nowhere.
  let raw: string | undefined;
  let basis = 'transaction';
  if (parsed.status === 'text') {
    raw = parsed.message;
    basis = 'message';
  } else if (parsed.status === 'typed_data') {
    raw = parsed.rawJson;
    basis = 'typedData';
  } else if (parsed.status === 'transaction') {
    raw = parsed.rawJson;
    if (parsed.balanceChange) basis = 'simulated';
  }

  return (
    <section aria-label={t(`${key}.verdictLabel`)} className={cardClassName}>
      <header className="flex items-center gap-10 px-16 py-12">
        <span
          className={cn(
            'grid h-28 w-28 shrink-0 place-items-center rounded-term-element',
            LEVELS[level].mark
          )}
        >
          <LevelGlyph level={level} />
        </span>
        <h4 className="m-0 min-w-0 flex-1 text-term-body-16 font-bold text-term-title-1">
          {t(`${key}.verdict.${level}`, {
            count: checks.filter((check) => check.level === level).length,
          })}
        </h4>
        {checked && notice && (
          <span className="shrink-0 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-6 py-2 text-term-caption-1 font-medium text-term-text-foot">
            {notice}
          </span>
        )}
        {checked && (
          <span className={cn(footClassName, 'shrink-0')}>
            {t(`${key}.checkCount`, { count: checks.length })}
          </span>
        )}
      </header>

      {checks.length > 0 && (
        <ul className="m-0 list-none p-0">
          {checks.map((check) => (
            <li key={check.id} className={rowClassName}>
              <LevelMark level={check.level} />
              <span className="text-term-text-foot">
                {t(`${key}.check.${check.id}`)}
              </span>
              <span
                className={cn(
                  '[overflow-wrap:anywhere]',
                  check.level === 'ok'
                    ? 'text-term-text-body'
                    : 'text-term-title-1'
                )}
              >
                {check.result}
              </span>
            </li>
          ))}
        </ul>
      )}

      <footer
        className={cn(
          footClassName,
          'border-t border-solid border-term-line px-16 py-10'
        )}
      >
        {result.status === 'unchecked'
          ? t(`${key}.unchecked.${result.reason}`)
          : t(`${key}.basis.${basis}`)}
        {checked && raw && (
          <>
            {' · '}
            <button
              type="button"
              aria-expanded={rawShown}
              className={wordClassName}
              onClick={() => setRawShown((shown) => !shown)}
            >
              {t(`${key}.${rawShown ? 'hide' : 'view'}`)}
            </button>
          </>
        )}
        {result.status === 'unchecked' && result.reason === 'failed' && (
          <>
            {' '}
            <button type="button" className={wordClassName} onClick={onRetry}>
              {t(`${key}.retry`)}
            </button>
          </>
        )}
      </footer>
      {checked && raw && rawShown && (
        <pre className="m-0 max-h-[240px] overflow-auto border-t border-solid border-term-line bg-term-card-bg-input px-16 py-12 font-mono text-term-caption-1 font-normal break-all whitespace-pre-wrap text-term-text-body">
          {raw}
        </pre>
      )}
    </section>
  );
};
