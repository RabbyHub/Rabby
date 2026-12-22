import React, { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import { cn } from '@/ui/utils/cn';
import { ChatBubble, ChatComposer, ChatLog } from '../components/Chat';
import type { ParsedSigningState } from '../pages/Security/Signatures/actions/useParsedSigningAction';
import { policyCheck, reviewChecks } from './reviewChecks';
import {
  askReview,
  reviewLanguage,
  reviewNotice,
  reviewOpeningQueryOptions,
} from './reviewQueries';
import { toReviewSnapshot } from './reviewTransport';
import type { ReviewSnapshot, ReviewTurn } from './reviewTransport';
import { useReviewChecks } from './useReviewChecks';
import { VerdictCard } from './VerdictCard';

const key = 'page.terminal.review';
const statusKey = 'page.terminal.security.signaturesPage.status';
const MAX_QUESTION_LENGTH = 500;

type Exchange = {
  id: number;
  kind: 'exchange';
  question: string;
  answer?: string;
  /** `stale`: the request changed before the answer came, so none is shown. */
  state: 'asking' | 'answered' | 'failed' | 'stale';
};
/** Only ever added to, so an entry keeps its place in the list. */
type Entry = Exchange | { kind: 'status'; status: RequestView['status'] };

const noteClassName = 'text-term-caption-1 font-normal text-term-text-foot';
const wordClassName =
  'cursor-pointer border-0 bg-transparent p-0 font-term text-term-caption-1 font-medium text-term-blue-default outline-none hover:underline focus-visible:underline disabled:cursor-not-allowed disabled:opacity-50';

const Thread = ({
  request,
  parsed,
  snapshot,
}: {
  request: RequestView;
  parsed: ParsedSigningState;
  snapshot: ReviewSnapshot;
}) => {
  const { t } = useTranslation();
  const language = reviewLanguage();
  const notice = reviewNotice(language);
  const { result, retry: retryChecks } = useReviewChecks(
    request,
    parsed,
    language
  );
  // The opening explains the request as it was when the review was opened.
  const [opened] = useState(snapshot);
  const [status, setStatus] = useState(snapshot.status);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nextIdRef = useRef(0);

  const opening = useQuery(reviewOpeningQueryOptions(opened, language));
  const { mutate } = useMutation({ mutationFn: askReview });

  // A change of status is told in the conversation, and a question still
  // waiting is left unanswered: its answer was for the request as it was.
  if (status !== snapshot.status) {
    setStatus(snapshot.status);
    setEntries((list) => [
      ...list.map((entry) =>
        entry.kind === 'exchange' && entry.state === 'asking'
          ? { ...entry, state: 'stale' as const }
          : entry
      ),
      { kind: 'status', status: snapshot.status },
    ]);
  }

  const exchanges = entries.filter(
    (entry): entry is Exchange => entry.kind === 'exchange'
  );
  // One at a time, so that an answer always belongs to the last question.
  const asking = exchanges.some((entry) => entry.state === 'asking');

  const ask = (id: number, question: string) => {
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
        ? [{ question: entry.question, answer: entry.answer }]
        : []
    );
    // These are not called once this thread is gone, which drops an answer
    // that comes after the request was revised or closed.
    mutate(
      { snapshot, turns, question, language },
      {
        onSuccess: (answer) => settle({ state: 'answered', answer }),
        onError: () => settle({ state: 'failed' }),
      }
    );
  };

  const submit = (question: string) => {
    if (asking) return;
    const id = nextIdRef.current++;
    setEntries((list) => [
      ...list,
      { id, kind: 'exchange', question, state: 'asking' },
    ]);
    ask(id, question);
  };

  const retry = (entry: Exchange) => {
    if (asking) return;
    setEntries((list) =>
      list.map((item) =>
        item.kind === 'exchange' && item.id === entry.id
          ? { ...entry, state: 'asking' }
          : item
      )
    );
    ask(entry.id, entry.question);
  };

  const asked = new Set(exchanges.map((entry) => entry.question));
  const suggestions = (opening.data?.suggestions ?? []).filter(
    (question) => !asked.has(question)
  );
  const last = entries[entries.length - 1];

  return (
    <div className="flex max-h-[600px] min-h-0 flex-1 flex-col">
      <ChatLog
        followKey={
          last &&
          `${entries.length}:${last.kind === 'exchange' ? last.state : ''}`
        }
        label={t(`${key}.label`)}
        className="px-0"
      >
        <VerdictCard
          result={result}
          policy={policyCheck(request, t)}
          parsed={parsed}
          notice={reviewChecks?.notice?.(language)}
          onRetry={retryChecks}
        />

        {notice && (
          <p className={cn(noteClassName, 'm-0 text-center')}>{notice}</p>
        )}

        {opening.data ? (
          <ChatBubble wide text={opening.data.content} />
        ) : opening.isError ? (
          <p role="alert" className={cn(noteClassName, 'm-0 flex gap-8')}>
            {t(`${key}.openFailed`)}
            <button
              type="button"
              className={wordClassName}
              onClick={() => void opening.refetch()}
            >
              {t(`${key}.retry`)}
            </button>
          </p>
        ) : (
          <p role="status" className={cn(noteClassName, 'm-0')}>
            {t(`${key}.reviewing`)}
          </p>
        )}

        {entries.map((entry, index) =>
          entry.kind === 'status' ? (
            <p key={index} className={cn(noteClassName, 'm-0 text-center')}>
              {t(`${key}.statusChanged`, {
                status: t(`${statusKey}.${entry.status}`),
              })}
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
                        disabled={asking}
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
                <ChatBubble wide text={entry.answer} />
              )}
              {entry.state === 'asking' && (
                <p role="status" className={cn(noteClassName, 'm-0')}>
                  {t(`${key}.thinking`)}
                </p>
              )}
            </React.Fragment>
          )
        )}
      </ChatLog>

      <footer className="flex shrink-0 flex-col gap-8">
        {suggestions.length > 0 && (
          <div
            role="group"
            aria-label={t(`${key}.suggestions`)}
            className="flex flex-wrap gap-8"
          >
            {suggestions.map((question) => (
              <button
                key={question}
                type="button"
                disabled={asking}
                className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-6 text-left font-term text-term-caption-1 font-medium text-term-text-body outline-none hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => submit(question)}
              >
                {question}
              </button>
            ))}
          </div>
        )}
        <ChatComposer
          inputRef={inputRef}
          value={draft}
          onChange={setDraft}
          onSubmit={(question) => {
            if (asking) return;
            setDraft('');
            submit(question);
          }}
          placeholder={t(`${key}.placeholder`)}
          sendLabel={t(`${key}.send`)}
          busy={asking}
          maxLength={MAX_QUESTION_LENGTH}
        />
        <p className={cn(noteClassName, 'm-0')}>{t(`${key}.disclaimer`)}</p>
      </footer>
    </div>
  );
};

/**
 * The conversation about one signing request, beside its details.
 *
 * - It only explains. It is given what the wallet already shows of the
 *   request and nothing to decide with: no approval, no account, no wallet.
 * - A thread belongs to one revision of the request. Once the request is
 *   revised or its policy changes, the thread and any answer still on its
 *   way are dropped.
 * - It is kept in memory only, while the request is open.
 */
export const ReviewChat = ({
  request,
  parsed,
}: {
  request: RequestView;
  /** The request's data, as the wallet read it. */
  parsed: ParsedSigningState;
}) => {
  const snapshot = toReviewSnapshot(request);

  return (
    <Thread
      key={`${snapshot.requestId}:${snapshot.revision}:${snapshot.policyVersion}`}
      request={request}
      parsed={parsed}
      snapshot={snapshot}
    />
  );
};
