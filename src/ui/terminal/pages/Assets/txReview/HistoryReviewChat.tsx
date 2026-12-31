import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { cn } from '@/ui/utils/cn';
import {
  ChatBubble,
  ChatComposer,
  ChatLog,
  ChatThinking,
} from '../../../components/Chat';
import type { ReviewCheckLevel } from '../../../review/reviewChecks';
import { LevelMark } from '../../../review/VerdictCard';
import {
  answerHistoryTxQuestion,
  buildHistoryVerdictSummary,
  computeHistoryVerdict,
  evaluateHistoryTxChecks,
  getSuggestedHistoryQuestions,
} from './txReviewEngine';
import type {
  HistoryReviewAnswer,
  HistoryReviewCheck,
  HistoryReviewContext,
  HistoryReviewTopic,
} from './txReviewEngine';

const REVIEW_KEY = 'page.terminal.review';
const TX_REVIEW_KEY = 'page.terminal.assets.txReview';
const MAX_QUESTION_LENGTH = 500;
const ANSWER_PULSE_MS = 220;

const VERDICT_TONES: Record<
  ReviewCheckLevel,
  { badge: string; path: string }
> = {
  ok: {
    badge: 'bg-term-green-bg-1 text-term-green-default',
    path: 'm3.5 8.5 3 3 6-7',
  },
  warn: {
    badge: 'bg-term-orange-bg-1 text-term-orange-default',
    path: 'M8 3.5V9M8 12.2v.3',
  },
  danger: {
    badge: 'bg-term-red-bg-1 text-term-red-default',
    path: 'm4.5 4.5 7 7m0-7-7 7',
  },
  unknown: {
    badge: 'bg-term-card-bg-small text-term-text-foot',
    path: 'M4 8h8',
  },
};

type Exchange = {
  id: number;
  question: string;
  offered?: HistoryReviewTopic;
  state: 'asking' | 'answered';
  answer?: HistoryReviewAnswer;
};

const columnClassName = 'mx-auto flex w-full max-w-[720px] flex-col';
const noteClassName = 'text-term-caption-1 font-normal text-term-text-foot';

/** 复用 ReviewChat 风格的事实回答气泡（展示回答、核查依据与行动建议） */
const AnswerBubble = ({ answer }: { answer: HistoryReviewAnswer }) => {
  const { t } = useTranslation();
  return (
    <ChatBubble text={answer.text}>
      {answer.facts.length > 0 ? (
        <ul className="m-0 mt-8 flex list-none flex-col gap-6 border-0 border-t border-solid border-term-line p-0 pt-8">
          {answer.facts.map((fact) => (
            <li
              key={fact.id}
              className="grid grid-cols-[16px_88px_minmax(0,1fr)] items-start gap-x-8"
            >
              <LevelMark level={fact.level} />
              <span className="text-term-text-foot">
                {t(`${TX_REVIEW_KEY}.check.${fact.id}`)}
              </span>
              <span className="[overflow-wrap:anywhere]">{fact.result}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {answer.advice ? (
        <p className="m-0 mt-8 border-0 border-t border-solid border-term-line pt-8 text-term-text-body">
          {answer.advice}
        </p>
      ) : null}
    </ChatBubble>
  );
};

/** 历史交易安全核查结果卡片（视觉结构完全对齐 Signatures 的 VerdictCard） */
const HistoryVerdictCard = ({
  checks,
  tx,
}: {
  checks: HistoryReviewCheck[];
  tx: TxHistoryItemRow;
}) => {
  const { t } = useTranslation();
  const [rawShown, setRawShown] = useState(false);
  const verdict = computeHistoryVerdict(checks);
  const tone = VERDICT_TONES[verdict];
  const issueCount = checks.filter((c) => c.level === verdict).length;

  const rawJson = useMemo(() => {
    try {
      return JSON.stringify(
        {
          id: tx.id,
          chain: tx.chain,
          cate_id: tx.cate_id,
          project_id: tx.project_id,
          time_at: tx.time_at,
          is_scam: tx.is_scam,
          is_small_tx: tx.is_small_tx,
          other_addr: tx.other_addr,
          tx: tx.tx,
          sends: tx.sends?.map((s) => ({
            token_id: s.token_id,
            amount: s.amount,
            to_addr: s.to_addr,
          })),
          receives: tx.receives?.map((r) => ({
            token_id: r.token_id,
            amount: r.amount,
            from_addr: r.from_addr,
          })),
          token_approve: tx.token_approve,
        },
        null,
        2
      );
    } catch {
      return '';
    }
  }, [tx]);

  return (
    <section
      aria-label={t(`${REVIEW_KEY}.verdictLabel`)}
      className="overflow-hidden rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large"
    >
      <header className="flex items-center gap-10 px-16 py-12">
        <span
          className={cn(
            'grid h-28 w-28 shrink-0 place-items-center rounded-term-element',
            tone.badge
          )}
        >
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
            <path d={tone.path} />
          </svg>
        </span>
        <h4 className="m-0 min-w-0 flex-1 text-term-body-16 font-bold text-term-title-1">
          {t(`${TX_REVIEW_KEY}.verdict.${verdict}`, { count: issueCount })}
        </h4>
        <span className="shrink-0 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-6 py-2 text-term-caption-1 font-medium text-term-text-foot">
          {t(`${TX_REVIEW_KEY}.localCheckTag`)}
        </span>
        <span className={cn(noteClassName, 'shrink-0')}>
          {t(`${REVIEW_KEY}.checkCount`, { count: checks.length })}
        </span>
      </header>

      <ul className="m-0 list-none p-0">
        {checks.map((check) => (
          <li
            key={check.id}
            className="grid grid-cols-[16px_104px_minmax(0,1fr)] items-start gap-x-8 border-t border-solid border-term-line px-16 py-10 text-term-body-14 font-normal"
          >
            <LevelMark level={check.level} />
            <span className="text-term-text-foot">
              {t(`${TX_REVIEW_KEY}.check.${check.id}`)}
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

      <footer
        className={cn(
          noteClassName,
          'border-t border-solid border-term-line px-16 py-10'
        )}
      >
        {t(`${TX_REVIEW_KEY}.basis`)}
        {rawJson ? (
          <>
            {' · '}
            <button
              type="button"
              aria-expanded={rawShown}
              onClick={() => setRawShown((prev) => !prev)}
              className="cursor-pointer border-0 bg-transparent p-0 font-term text-term-caption-1 font-medium text-term-brand-default outline-none transition-colors hover:text-term-title-1 hover:underline focus-visible:underline"
            >
              {t(`${REVIEW_KEY}.${rawShown ? 'hide' : 'view'}`)}
            </button>
          </>
        ) : null}
      </footer>

      {rawJson && rawShown ? (
        <pre className="m-0 max-h-[240px] overflow-auto border-t border-solid border-term-line bg-term-card-bg-input px-16 py-12 font-mono text-term-caption-1 font-normal break-all whitespace-pre-wrap text-term-text-body">
          {rawJson}
        </pre>
      ) : null}
    </section>
  );
};

/** 历史交易右侧安全审核与交互式问答面板（纯内存会话，不持久化敏感信息） */
export const HistoryReviewChat = ({
  tx,
  context,
}: {
  tx: TxHistoryItemRow;
  context: HistoryReviewContext;
}) => {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextIdRef = useRef(1);
  const [draft, setDraft] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);

  useEffect(() => {
    setExchanges([]);
    setDraft('');
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [tx._id]);

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    []
  );

  const checks = useMemo(() => evaluateHistoryTxChecks(tx, context, t), [
    tx,
    context,
    t,
  ]);
  const summaryText = useMemo(
    () => buildHistoryVerdictSummary(checks, tx, context, t),
    [checks, tx, context, t]
  );

  const busy = exchanges.some((e) => e.state === 'asking');
  const askedTopics = useMemo(
    () =>
      exchanges
        .map((e) => e.offered)
        .filter((topic): topic is HistoryReviewTopic => Boolean(topic)),
    [exchanges]
  );
  const offers = useMemo(
    () => (busy ? [] : getSuggestedHistoryQuestions(tx, checks, askedTopics)),
    [busy, tx, checks, askedTopics]
  );

  const submitQuestion = (question: string, offered?: HistoryReviewTopic) => {
    const trimmed = question.trim();
    if (!trimmed || busy) {
      return;
    }
    const id = nextIdRef.current++;
    setExchanges((prev) => [
      ...prev,
      { id, question: trimmed, offered, state: 'asking' },
    ]);

    const answer = answerHistoryTxQuestion(
      trimmed,
      offered,
      tx,
      checks,
      context,
      t
    );
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setExchanges((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, state: 'answered', answer } : item
        )
      );
    }, ANSWER_PULSE_MS);
  };

  const last = exchanges[exchanges.length - 1];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ChatLog
        followKey={last ? `${exchanges.length}:${last.state}` : undefined}
        label={t(`${TX_REVIEW_KEY}.chatLabel`)}
        className="px-0"
      >
        <div className={cn(columnClassName, 'gap-16')}>
          <HistoryVerdictCard checks={checks} tx={tx} />
          <ChatBubble text={summaryText} />

          {exchanges.map((entry) => (
            <React.Fragment key={entry.id}>
              <ChatBubble mine text={entry.question} />
              {entry.state === 'answered' && entry.answer ? (
                <AnswerBubble answer={entry.answer} />
              ) : (
                <ChatBubble>
                  <ChatThinking label={t(`${REVIEW_KEY}.thinking`)} />
                </ChatBubble>
              )}
            </React.Fragment>
          ))}

          {offers.length > 0 ? (
            <div
              role="group"
              aria-label={t(`${REVIEW_KEY}.suggestions`)}
              className="flex flex-wrap gap-8"
            >
              {offers.map((topic) => {
                const text = t(`${TX_REVIEW_KEY}.question.${topic}`);
                return (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => submitQuestion(text, topic)}
                    className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-6 text-left font-term text-term-caption-1 font-medium text-term-text-body outline-none hover:border-term-brand-disable hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default"
                  >
                    {text}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </ChatLog>

      <footer className={cn(columnClassName, 'shrink-0 gap-8')}>
        <ChatComposer
          inputRef={inputRef}
          value={draft}
          onChange={setDraft}
          onSubmit={(question) => {
            if (busy) return;
            setDraft('');
            submitQuestion(question);
          }}
          placeholder={t(`${TX_REVIEW_KEY}.placeholder`)}
          sendLabel={t(`${REVIEW_KEY}.send`)}
          busy={busy}
          maxLength={MAX_QUESTION_LENGTH}
        />
        <p className={cn(noteClassName, 'm-0')}>
          {t(`${TX_REVIEW_KEY}.disclaimer`)}
        </p>
      </footer>
    </div>
  );
};
