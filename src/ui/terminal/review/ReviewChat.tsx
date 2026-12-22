import React, { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import { cn } from '@/ui/utils/cn';
import {
  ChatBubble,
  ChatComposer,
  ChatLog,
  ChatThinking,
} from '../components/Chat';
import type { ParsedSigningState } from '../pages/Security/Signatures/actions/useParsedSigningAction';
import { adviceOf, policyCheck, reviewChecks } from './reviewChecks';
import type { ReviewCheck } from './reviewChecks';
import {
  askReview,
  canAskReview,
  reviewLanguage,
  reviewNotice,
} from './reviewQueries';
import { nextQuestions, reviewScenarioOf } from './reviewQuestions';
import type { ReviewQuestion } from './reviewQuestions';
import { toReviewSnapshot } from './reviewTransport';
import type { ReviewAnswer, ReviewTurn } from './reviewTransport';
import { useReviewChecks } from './useReviewChecks';
import { LevelMark, VerdictCard } from './VerdictCard';

const key = 'page.terminal.review';
const statusKey = 'page.terminal.security.signaturesPage.status';
const MAX_QUESTION_LENGTH = 500;

type Exchange = {
  id: number;
  kind: 'exchange';
  question: string;
  /** Set when it was one of the offered questions. */
  offered?: ReviewQuestion;
  answer?: ReviewAnswer;
  /** The checks the answer rests on, as they stood when it was asked. */
  facts?: ReviewCheck[];
  /** `stale`: the request changed before the answer came, so none is shown. */
  state: 'asking' | 'answered' | 'failed' | 'stale';
};
/** Only ever added to, so an entry keeps its place in the list. */
type Entry =
  | Exchange
  | { kind: 'closed'; status: RequestView['status']; at: number };

/** Lines stay short enough to read however wide the panel is. */
const columnClassName = 'mx-auto flex w-full max-w-[720px] flex-col';
const noteClassName = 'text-term-caption-1 font-normal text-term-text-foot';
const wordClassName =
  'cursor-pointer border-0 bg-transparent p-0 font-term text-term-caption-1 font-medium text-term-blue-default outline-none hover:underline focus-visible:underline disabled:cursor-not-allowed disabled:opacity-50';

/** An answer: what it comes to, what it rests on, and what to do. */
const Answer = ({
  answer: { text, advice },
  facts = [],
}: {
  answer: ReviewAnswer;
  facts?: ReviewCheck[];
}) => {
  const { t } = useTranslation();
  return (
    <ChatBubble wide text={text}>
      {facts.length > 0 && (
        <ul className="m-0 mt-8 flex list-none flex-col gap-6 border-0 border-t border-solid border-term-line p-0 pt-8">
          {facts.map((fact) => (
            <li
              key={fact.id}
              className="grid grid-cols-[16px_88px_minmax(0,1fr)] items-start gap-x-8"
            >
              <LevelMark level={fact.level} />
              <span className="text-term-text-foot">
                {t(`${key}.check.${fact.id}`)}
              </span>
              <span>{fact.result}</span>
            </li>
          ))}
        </ul>
      )}
      {advice && (
        <p className="m-0 mt-8 border-0 border-t border-solid border-term-line pt-8 text-term-text-body">
          {advice}
        </p>
      )}
    </ChatBubble>
  );
};

type ReviewProps = {
  request: RequestView;
  /** The request's data, as the wallet read it. */
  parsed: ParsedSigningState;
};

const Thread = ({ request, parsed }: ReviewProps) => {
  const { t } = useTranslation();
  const language = reviewLanguage();
  const notice = reviewNotice(language);
  const { result, retry: retryChecks } = useReviewChecks(
    request,
    parsed,
    language
  );
  const [status, setStatus] = useState(request.status);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nextIdRef = useRef(0);

  const { mutate } = useMutation({ mutationFn: askReview });

  // A question still waiting when the status changes is left unanswered: its
  // answer was for the request as it was. The conversation says when the
  // request was closed.
  if (status !== request.status) {
    const { settledAt } = request;
    setStatus(request.status);
    setEntries((list) => [
      ...list.map((entry) =>
        entry.kind === 'exchange' && entry.state === 'asking'
          ? { ...entry, state: 'stale' as const }
          : entry
      ),
      ...(settledAt === undefined
        ? []
        : [{ kind: 'closed' as const, status: request.status, at: settledAt }]),
    ]);
  }

  const policy = policyCheck(request, t);
  const checks = [
    ...(result.status === 'checked' ? result.checks : []),
    ...(policy ? [policy] : []),
  ];
  const scenario = reviewScenarioOf(parsed, request.signingKind);

  const exchanges = entries.filter(
    (entry): entry is Exchange => entry.kind === 'exchange'
  );
  // One at a time, so that an answer always belongs to the last question.
  const asking = exchanges.some((entry) => entry.state === 'asking');

  // Questions wait for the checks, which are what an answer explains.
  const busy = asking || result.status === 'checking';

  const ask = (id: number, question: string, offered?: ReviewQuestion) => {
    // Only an exchange still waiting takes an answer.
    const settle = (patch: Partial<Exchange>) =>
      setEntries((list) =>
        list.map((entry) =>
          entry.kind === 'exchange' &&
          entry.id === id &&
          entry.state === 'asking'
            ? { ...entry, ...patch }
            : entry
        )
      );
    const turns: ReviewTurn[] = exchanges.flatMap((entry) =>
      entry.state === 'answered' && entry.answer !== undefined
        ? [
            {
              question: entry.question,
              answer: [entry.answer.text, entry.answer.advice]
                .filter(Boolean)
                .join('\n'),
            },
          ]
        : []
    );
    // These are not called once this thread is gone, which drops an answer
    // that comes after the request was revised or closed.
    mutate(
      {
        snapshot: toReviewSnapshot(request, scenario, checks),
        turns,
        question,
        offered,
        language,
      },
      {
        onSuccess: (answer) =>
          settle({
            state: 'answered',
            answer,
            facts: checks.filter(({ id: check }) =>
              answer.facts?.includes(check)
            ),
            offered: offered ?? answer.covers,
          }),
        onError: () => settle({ state: 'failed' }),
      }
    );
  };

  const submit = (question: string, offered?: ReviewQuestion) => {
    if (busy) return;
    const id = nextIdRef.current++;
    setEntries((list) => [
      ...list,
      { id, kind: 'exchange', question, offered, state: 'asking' },
    ]);
    ask(id, question, offered);
  };

  const retry = (entry: Exchange) => {
    if (busy) return;
    setEntries((list) =>
      list.map((item) =>
        item.kind === 'exchange' && item.id === entry.id
          ? { ...entry, state: 'asking' }
          : item
      )
    );
    ask(entry.id, entry.question, entry.offered);
  };

  const offers =
    canAskReview() && !busy
      ? nextQuestions(
          scenario,
          checks,
          [
            ...exchanges.flatMap(({ offered }) => offered ?? []),
            // Nothing is left to check before signing.
            ...(request.settledAt === undefined ? [] : ['check' as const]),
          ],
          exchanges.length === 0
        )
      : [];
  const last = entries[entries.length - 1];

  return (
    <div className="flex max-h-[max(600px,calc(100vh-220px))] min-h-0 flex-1 flex-col">
      <ChatLog
        followKey={
          last &&
          `${entries.length}:${last.kind === 'exchange' ? last.state : ''}`
        }
        label={t(`${key}.label`)}
        className="px-0"
      >
        <div className={cn(columnClassName, 'gap-16')}>
          <VerdictCard
            result={result}
            checks={checks}
            parsed={parsed}
            notice={reviewChecks?.notice?.(language)}
            onRetry={retryChecks}
          />
          {result.status === 'checked' && (
            <ChatBubble wide text={adviceOf(checks, request, t)} />
          )}

          {entries.map((entry, index) =>
            entry.kind === 'closed' ? (
              <p key={index} className={cn(noteClassName, 'm-0 text-center')}>
                {t(`${statusKey}.${entry.status}`)} ·{' '}
                {dayjs(entry.at).format('HH:mm')}
              </p>
            ) : (
              <React.Fragment key={index}>
                <ChatBubble
                  wide
                  mine
                  text={entry.question}
                  note={
                    entry.state === 'failed' ? (
                      <span className="flex items-center gap-8 text-term-caption-1 font-normal text-term-red-default">
                        {t(`${key}.failed`)}
                        <button
                          type="button"
                          disabled={busy}
                          className={wordClassName}
                          onClick={() => retry(entry)}
                        >
                          {t(`${key}.retry`)}
                        </button>
                      </span>
                    ) : entry.state === 'stale' ? (
                      <span className={noteClassName}>{t(`${key}.stale`)}</span>
                    ) : null
                  }
                />
                {entry.state === 'answered' && entry.answer !== undefined && (
                  <Answer answer={entry.answer} facts={entry.facts} />
                )}
                {entry.state === 'asking' && (
                  <ChatBubble wide>
                    <ChatThinking label={t(`${key}.thinking`)} />
                  </ChatBubble>
                )}
              </React.Fragment>
            )
          )}

          {offers.length > 0 && (
            <div
              role="group"
              aria-label={t(`${key}.suggestions`)}
              className="flex flex-wrap gap-8"
            >
              {offers.map((offered) => {
                const question = t(`${key}.question.${offered}`);
                return (
                  <button
                    key={offered}
                    type="button"
                    className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-6 text-left font-term text-term-caption-1 font-medium text-term-text-body outline-none hover:border-term-brand-disable hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default"
                    onClick={() => submit(question, offered)}
                  >
                    {question}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </ChatLog>

      <footer className={cn(columnClassName, 'shrink-0 gap-8')}>
        {canAskReview() ? (
          <>
            <ChatComposer
              inputRef={inputRef}
              value={draft}
              onChange={setDraft}
              onSubmit={(question) => {
                if (busy) return;
                setDraft('');
                submit(question);
              }}
              placeholder={t(`${key}.placeholder`)}
              sendLabel={t(`${key}.send`)}
              busy={busy}
              maxLength={MAX_QUESTION_LENGTH}
            />
            <p className={cn(noteClassName, 'm-0')}>
              {t(`${key}.disclaimer`)} {notice}
            </p>
          </>
        ) : (
          <p className={cn(noteClassName, 'm-0 text-center')}>
            {t(`${key}.askUnavailable`)}
          </p>
        )}
      </footer>
    </div>
  );
};

/**
 * The review of one signing request, beside its details: the verdict of the
 * checks, and a conversation about it.
 *
 * - The checks are rules and run by themselves. The AI is asked only when the
 *   user asks, and cannot change the verdict.
 * - It only explains. It is given what the wallet already shows of the
 *   request and nothing to decide with: no approval, no account, no wallet.
 * - A thread belongs to one revision of the request. Once the request is
 *   revised or its policy changes, the thread and any answer still on its
 *   way are dropped.
 * - It is kept in memory only, while the request is open.
 */
export const ReviewChat = ({ request, parsed }: ReviewProps) => (
  <Thread
    key={`${request.requestId}:${request.revision}:${request.policyVersion}`}
    request={request}
    parsed={parsed}
  />
);
