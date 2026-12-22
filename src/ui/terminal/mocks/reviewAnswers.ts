import i18n from 'i18next';
import { hostOf } from '../review/host';
import type { ReviewCheckId } from '../review/reviewChecks';
import type { ReviewQuestion } from '../review/reviewQuestions';
import type {
  ReviewSnapshot,
  ReviewTransport,
} from '../review/reviewTransport';
import { later, say } from './shared';
import type { Text } from './shared';

// A stand-in for the review service, to try the conversation before a real
// one exists. It explains the checks on the card in fixed words, with their
// own results as the facts. It never judges a request safe.

type Topic = ReviewQuestion | 'status';
type Answer = {
  text: Text;
  /** Checks whose results are listed under the text. */
  facts?: ReviewCheckId[];
};

const ANSWER_DELAY_MS = 700;

const NOTICE: Text = {
  en: 'Demo answers: made in this tab, without any AI.',
  zh: '演示回答：在当前标签页生成，没有使用 AI。',
};

/** For typed questions. The first match wins. */
const KEYWORDS: [Topic, RegExp][] = [
  ['worst', /worst|risk|danger|go wrong|最坏|风险|危险|损失|会怎样/i],
  ['expire', /deadline|expire|截止|过期/i],
  ['revoke', /revoke|take.*back|undo|撤销|收回/i],
  ['minimum', /minimum|slippage|最少|最低|滑点/i],
  ['price', /price|rate|价格|汇率/i],
  ['recipient', /recipient|receiver|to whom|收款|给谁|对方/i],
  ['spender', /spender|who can|谁能|被授权/i],
  ['amount', /allowance|how much|额度|多少/i],
  ['contract', /contract|合约/i],
  ['domain', /domain|site|phish|fake|网站|域名|钓鱼|假的/i],
  ['funds', /asset|fund|money|资产|钱/i],
  ['fields', /field|raw|字段|原始/i],
  ['message', /message|text|say|文字|内容|说了/i],
  ['status', /status|signed|happen|状态|签了吗|后来/i],
  ['check', /check|before|verify|核对|检查/i],
];

const worst = ({ scenario }: ReviewSnapshot): Answer => {
  switch (scenario) {
    case 'swap':
      return {
        text: {
          en:
            'At worst the price runs to the floor and you receive only the minimum. Past it the transaction fails and only the network fee is spent. That holds only if what you buy comes to your own address.',
          zh:
            '最坏是成交价走到下限，你只收到最少的数量。超过下限，交易会失败，只损失网络费。前提是买到的资产回到你自己的地址。',
        },
        facts: ['recipient', 'minimum'],
      };
    case 'send':
      return {
        text: {
          en:
            'A transfer cannot be undone. If the recipient is not who you mean, the amount is gone.',
          zh: '转出后不能撤回。如果收款地址不是你要转的人，这笔钱就拿不回来。',
        },
        facts: ['recipient', 'amount'],
      };
    case 'approve':
      return {
        text: {
          en:
            'The spender can take up to the allowance at any time until you revoke it. If that contract is broken into, the allowance is exposed with it.',
          zh:
            '在你撤销之前，被授权地址随时可以拿走额度以内的代币。如果那个合约被攻破，这部分额度也跟着暴露。',
        },
        facts: ['spender', 'allowance'],
      };
    case 'permit':
      return {
        text: {
          en:
            'Whoever holds the signature can submit it before the deadline, and the spender can then take up to the allowance. You would see no transaction of your own.',
          zh:
            '谁拿到这个签名，都能在截止时间前提交，被授权地址随后就能拿走额度以内的代币。你这边不会有自己发出的交易。',
        },
        facts: ['spender', 'allowance', 'deadline'],
      };
    case 'message':
      return {
        text: {
          en:
            'The website could use the signature to act as you there. A text signature is not a transaction and pays no network fee.',
          zh:
            '网站可能拿这个签名在它那里以你的身份操作。文本签名不是交易，也不花网络费。',
        },
        facts: ['kind'],
      };
    default:
      return {
        text: {
          en:
            'The checks could not tell in full what this request does, so I cannot say how bad it could get. If you cannot tell either, do not sign it.',
          zh:
            '检查没能完全看懂这笔请求要做什么，所以我说不出最坏会怎样。如果你也看不懂，就不要签。',
        },
        facts: ['kind', 'assets'],
      };
  }
};

const ANSWERS: Record<Topic, (snapshot: ReviewSnapshot) => Answer> = {
  worst,
  domain: ({ origin }) => {
    const host = hostOf(origin);
    return {
      text: {
        en: `The request came from ${host}. Compare it letter by letter with the address you meant to open. I cannot tell a good copy of a website from the real one.`,
        zh: `请求来自 ${host}。请和你本来要打开的网址逐个字母比对。仿得很像的假网站，我分辨不出来。`,
      },
    };
  },
  contract: () => ({
    text: {
      en:
        'This is all the wallet knows of the contract. Having used it before does not make this request safe.',
      zh: '钱包对这个合约的了解就是这些。以前用过它，不能证明这一笔就安全。',
    },
    facts: ['contract'],
  }),
  minimum: () => ({
    text: {
      en:
        'The request sets a floor. If the trade would give you less, it fails instead of filling at a worse price.',
      zh:
        '请求里写了下限。成交时如果少于这个数，交易会失败，而不是按更差的价格成交。',
    },
    facts: ['minimum'],
  }),
  price: () => ({
    text: {
      en:
        'Within the floor, you receive less than the quote but at least the minimum. Past it, the transaction fails and only the network fee is spent.',
      zh:
        '价格在下限之内变动，你会收到少于报价、但不少于下限的数量。超过下限，交易失败，只花掉网络费。',
    },
    facts: ['minimum'],
  }),
  recipient: () => ({
    text: {
      en:
        'Compare the whole address on the left with the one you were given, not just its two ends.',
      zh: '请把左边的整串地址和对方给你的比对，不能只看头尾。',
    },
    facts: ['recipient'],
  }),
  check: () => ({
    text: {
      en:
        'Check these on the left. If any of them is not what you intended, reject the request. I cannot do that for you.',
      zh:
        '请在左边核对下面几项。有一项和你的意图不符，就拒绝。我不能替你操作。',
    },
    facts: ['website', 'recipient', 'amount', 'network'],
  }),
  spender: () => ({
    text: {
      en:
        'This address, not the website itself, is what will be able to move your tokens.',
      zh: '能动用你代币的是这个地址，而不是网站本身。',
    },
    facts: ['spender'],
  }),
  revoke: ({ scenario }) => ({
    text:
      scenario === 'permit'
        ? {
            en:
              'A signature cannot be taken back: it can be submitted until the deadline. Once it has been submitted, you can revoke the allowance under Security, Approvals.',
            zh:
              '签名本身收不回来，截止时间前都能被提交。提交之后，可以在「安全」的授权页撤销额度。',
          }
        : {
            en:
              'Revoke it under Security, Approvals. That is a transaction of its own and costs a network fee.',
            zh: '在「安全」的授权页撤销。撤销本身是一笔交易，要花网络费。',
          },
  }),
  amount: () => ({
    text: {
      en:
        'If the website needs it for one action only, an allowance close to that action’s amount limits what can be taken later.',
      zh: '如果网站只做一次操作，额度越接近那次的金额，以后能被拿走的就越少。',
    },
    facts: ['allowance'],
  }),
  expire: () => ({
    text: {
      en:
        'After the deadline the signature can no longer be submitted. An allowance it already made is not undone by that.',
      zh: '过了截止时间，这个签名就不能再提交。但已经生效的额度不会因此取消。',
    },
    facts: ['deadline'],
  }),
  funds: () => ({
    text: {
      en:
        'Signing it is not a transaction, so nothing moves at that moment. What it allows afterwards depends on its content.',
      zh:
        '签名不是交易，签的那一刻不会动用资产。之后能用它做什么，取决于内容。',
    },
    facts: ['kind'],
  }),
  fields: () => ({
    text: {
      en:
        'The raw data on the left holds every field, exactly as it would be signed. A field you cannot explain is a reason not to sign.',
      zh:
        '左边的原始数据里有每一个字段，签的就是这些。有解释不了的字段，就有理由不签。',
    },
    facts: ['kind', 'network'],
  }),
  message: () => ({
    text: {
      en:
        'The full text is on the left. Read all of it: that is what you would be agreeing to.',
      zh: '全文在左边。请读完整段，你签的就是这些内容。',
    },
    facts: ['text'],
  }),
  status: ({ status }) => {
    const word = i18n.t(
      `page.terminal.security.signaturesPage.status.${status}`
    );
    return {
      text: { en: `Its status is: ${word}.`, zh: `它现在的状态是：${word}。` },
    };
  },
};

/** For a question it has no words for. */
const everything = ({ checks }: ReviewSnapshot): Answer => ({
  text: {
    en:
      'I can only go by this request’s own data, so I cannot answer that. This is what the checks found:',
    zh: '我只能依据这笔请求自身的数据，所以回答不了这个问题。检查的结果是：',
  },
  facts: checks.map(({ id }) => id),
});

export const mockReviewTransport: ReviewTransport = {
  ask: ({ snapshot, question, offered, language }) =>
    later(() => {
      const topic =
        offered ?? KEYWORDS.find(([, words]) => words.test(question))?.[0];
      const { text, facts = [] } = (topic ? ANSWERS[topic] : everything)(
        snapshot
      );
      const found = snapshot.checks
        .filter(({ id }) => facts.includes(id))
        .map(
          ({ id, result }) =>
            `• ${i18n.t(`page.terminal.review.check.${id}`)}: ${result}`
        );
      return [say(text, language), ...found].join('\n');
    }, ANSWER_DELAY_MS),

  notice: (language) => say(NOTICE, language),
};
