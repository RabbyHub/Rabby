import i18n from 'i18next';
import type { ReviewSnapshot, ReviewTransport } from './reviewTransport';

// A stand-in for the review service, to try the conversation before a real
// one exists. It answers in this tab and sends nothing anywhere. All it says
// restates the request and the wallet's own policy check: it never judges a
// request safe. Its texts are written here, in two languages, and are no
// part of the product's translations.

type Text = { en: string; zh: string };
type Topic = 'what' | 'risk' | 'check' | 'outcome';

const ANSWER_DELAY_MS = 700;
/** The wallet's own words for a risk level, a decision, a reason, a status. */
const WALLET_WORDS = 'page.terminal.security.signaturesPage';

const NOTICE: Text = {
  en:
    'Demo review: answers are made in this tab from the request’s own data. No AI service is contacted.',
  zh:
    '演示审查：回答在当前标签页根据这笔请求自身的数据生成，不会联系任何 AI 服务。',
};
const QUESTIONS: Record<Topic, Text> = {
  what: { en: 'What am I being asked to sign?', zh: '这笔请求要我签什么？' },
  risk: { en: 'Why this risk level?', zh: '为什么是这个风险等级？' },
  check: {
    en: 'What should I check before confirming?',
    zh: '确认前我该核对什么？',
  },
  outcome: { en: 'What happened to this request?', zh: '这笔请求后来怎样了？' },
};
const KEYWORDS: [Topic, RegExp][] = [
  ['risk', /risk|danger|safe|scam|风险|危险|安全|诈骗/i],
  ['check', /check|verify|confirm|before|核对|检查|确认/i],
  ['outcome', /happen|status|result|outcome|怎样|状态|结果/i],
  ['what', /what|sign|mean|签什么|内容|是什么|意思/i],
];

const isZh = (language: string) => /^zh/i.test(language);
const say = (text: Text, language: string) =>
  isZh(language) ? text.zh : text.en;

const walletWord = (
  group: 'risk' | 'policy' | 'reason' | 'status',
  code: string,
  language: string
) =>
  i18n.t(`${WALLET_WORDS}.${group}.${code}`, {
    lng: isZh(language) ? language : 'en',
    defaultValue: code,
  }) || code;

const hostOf = (origin: string) => {
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin;
  }
};

const isPending = ({ status }: ReviewSnapshot) =>
  status === 'queued' ||
  status === 'awaitingApproval' ||
  status === 'transferring' ||
  status === 'signing';

const what = (snapshot: ReviewSnapshot, language: string) => {
  const { title, description } = snapshot.summary;
  const asked = description ? `${title} (${description})` : title;
  return say(
    {
      en: `This is a signing request from ${hostOf(
        snapshot.origin
      )} on chain ID ${snapshot.chainId}. It asks for: ${asked}`,
      zh: `这是来自 ${hostOf(snapshot.origin)} 的签名请求，链 ID ${
        snapshot.chainId
      }。请求内容：${asked}`,
    },
    language
  );
};

const risk = (snapshot: ReviewSnapshot, language: string) => {
  const level = walletWord('risk', snapshot.riskLevel, language);
  const decision = walletWord('policy', snapshot.policyDecision, language);
  const reasons = snapshot.policyReasons
    .map((reason) => walletWord('reason', reason, language))
    .join(' ');
  return say(
    {
      en: `The wallet’s policy check says: ${level}, ${decision}. ${reasons}\nThat is the wallet’s rule result, not a judgment that the request is safe.`,
      zh: `钱包的规则检查结果：${level}，${decision}。${reasons}\n这是钱包规则的结果，不代表这笔请求是安全的。`,
    },
    language
  );
};

const outcome = (snapshot: ReviewSnapshot, language: string) => {
  const status = walletWord('status', snapshot.status, language);
  const reason = snapshot.outcomeReason
    ? ` ${walletWord('reason', snapshot.outcomeReason, language)}`
    : '';
  return say(
    {
      en: `Its status is: ${status}.${reason}`,
      zh: `它现在的状态是：${status}。${reason}`,
    },
    language
  );
};

const check = (snapshot: ReviewSnapshot, language: string) =>
  isPending(snapshot)
    ? say(
        {
          en: `Before confirming, check the details on the left:\n• the site is the one you meant to use: ${hostOf(
            snapshot.origin
          )}\n• the chain ID is the one you expect: ${
            snapshot.chainId
          }\n• the action, and every address and amount in it, match what you intended\nIf anything differs, reject it. I can’t confirm or reject for you.`,
          zh: `确认前，请在左侧核对：\n• 站点是否是你要用的：${hostOf(
            snapshot.origin
          )}\n• 链 ID 是否符合预期：${
            snapshot.chainId
          }\n• 操作内容以及其中的每个地址、金额是否与你的意图一致\n有任何不符就拒绝。我不能替你确认或拒绝。`,
        },
        language
      )
    : `${say(
        {
          en: 'There is nothing left to confirm on this request.',
          zh: '这笔请求已经没有需要确认的内容。',
        },
        language
      )} ${outcome(snapshot, language)}`;

const ANSWERS: Record<
  Topic,
  (snapshot: ReviewSnapshot, language: string) => string
> = { what, risk, check, outcome };

const topicOf = (question: string): Topic | undefined => {
  const asked = question.trim();
  const suggested = (Object.keys(QUESTIONS) as Topic[]).find(
    (topic) => QUESTIONS[topic].en === asked || QUESTIONS[topic].zh === asked
  );
  return suggested ?? KEYWORDS.find(([, words]) => words.test(asked))?.[0];
};

const later = <T>(answer: () => T, signal?: AbortSignal) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(answer()), ANSWER_DELAY_MS);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    });
  });

export const mockReviewTransport: ReviewTransport = {
  open: ({ snapshot, language, signal }) =>
    later(
      () => ({
        content: `${what(snapshot, language)}\n\n${risk(snapshot, language)}`,
        suggestions: ([
          'what',
          'risk',
          isPending(snapshot) ? 'check' : 'outcome',
        ] as const).map((topic) => say(QUESTIONS[topic], language)),
      }),
      signal
    ),

  ask: ({ snapshot, question, language }) =>
    later(() => {
      const topic = topicOf(question);
      if (topic) return ANSWERS[topic](snapshot, language);
      return `${say(
        {
          en:
            'I can only go by what this request itself contains, so I can’t answer that. What it does say:',
          zh:
            '我只能依据这笔请求自身的内容，所以回答不了这个问题。它本身的内容是：',
        },
        language
      )}\n${what(snapshot, language)}`;
    }),

  notice: (language) => say(NOTICE, language),
};
