import i18n from 'i18next';
import { hostOf } from '../review/host';
import type { ReviewCheckId } from '../review/reviewChecks';
import { belongsTo, isAnswerable } from '../review/reviewQuestions';
import type { ReviewQuestion, ReviewScenario } from '../review/reviewQuestions';
import type {
  ReviewSnapshot,
  ReviewTransport,
} from '../review/reviewTransport';
import { UNSIGNED } from '../review/unsigned';
import { later, say, signInOf } from './shared';
import type { Text } from './shared';

// A stand-in for the review service, to try the conversation before a real
// one exists. It explains the checks on the card in fixed words, with their
// own results as the facts. It never judges a request safe.

type Topic = ReviewQuestion | 'status' | 'fee';
type Answer = {
  text: Text;
  /** Checks whose results are listed under the text. */
  facts?: ReviewCheckId[];
};

/** The website a text signs in to, if it is a sign-in text. */
const signInHost = ({ scenario, summary }: ReviewSnapshot) =>
  scenario === 'message'
    ? signInOf((summary.description ?? '').replace(/^"/, ''))
    : undefined;

const ANSWER_DELAY_MS = 700;

const NOTICE: Text = {
  en: 'Demo answers: made in this tab, without any AI.',
  zh: '演示回答：在当前标签页生成，没有使用 AI。',
};

/** Topics that make sense for any request. */
const GENERAL: Topic[] = ['fee', 'worst', 'domain', 'funds', 'status', 'check'];

/** For typed questions. The request's own topics are matched first. */
const KEYWORDS: [Topic, RegExp][] = [
  ['fee', /\bfees?\b|\bgas\b|网络费|手续费/i],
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

const topicOf = (question: string, scenario: ReviewScenario) => {
  const matches = KEYWORDS.filter(([, words]) => words.test(question)).map(
    ([topic]) => topic
  );
  return (
    matches.find((topic) => topic === 'fee') ??
    matches.find((topic) => belongsTo(topic as ReviewQuestion, scenario)) ??
    matches.find((topic) => GENERAL.includes(topic))
  );
};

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
  fee: ({ scenario, signingKind }) => ({
    text:
      signingKind === 'eth_sendTransaction'
        ? {
            en:
              'The network fee is paid on top of the amounts in the request. I am not given its amount.',
            zh: '网络费在请求写明的金额之外另付。我拿不到具体数额。',
          }
        : {
            en: 'Signing this costs no network fee: it is not a transaction.',
            zh: '签这个不花网络费，它不是交易。',
          },
    facts: scenario === 'send' ? ['amount', 'network'] : [],
  }),
  domain: (snapshot) => {
    const host = hostOf(snapshot.origin);
    const named = signInHost(snapshot);
    const cannotTell = {
      en: 'I cannot tell a good copy of a website from the real one.',
      zh: '仿得很像的假网站，我分辨不出来。',
    };
    if (!named) {
      return {
        text: {
          en: `The request came from ${host}. ${cannotTell.en}`,
          zh: `请求来自 ${host}。${cannotTell.zh}`,
        },
        facts: ['website'],
      };
    }
    const matches = named.toLowerCase() === host.toLowerCase();
    return {
      text: matches
        ? {
            en: `The request came from ${host}, and the text names the same website. That rules out a mix-up between the two, not a fake website. ${cannotTell.en}`,
            zh: `请求来自 ${host}，文字里写的也是这个网站。这说明两者一致，但不能证明网站是真的。${cannotTell.zh}`,
          }
        : {
            en: `They do not match: the request came from ${host}, but the text signs you in to ${named}. That is how a fake website takes over a login.`,
            zh: `两者不一致：请求来自 ${host}，文字却用于登录 ${named}。假网站盗用登录就是这样做的。`,
          },
      facts: matches ? ['website'] : ['website', 'text'],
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
        'Compare these with what you meant to do, and the addresses in full, not just their two ends.',
      zh: '请把下面几项和你的本意比对。地址要核对整串，不能只看头尾。',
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
  funds: (snapshot) => {
    const { scenario, signingKind } = snapshot;
    if (signingKind === 'eth_sendTransaction') {
      return {
        text: {
          en:
            'It is a transaction, so it can. These are the assets and allowances the checks found in it.',
          zh: '它是一笔交易，所以可以。下面是检查到的资产变化和授权。',
        },
        facts: ['assets', 'amount', 'allowance'],
      };
    }
    if (scenario === 'permit') {
      return {
        text: {
          en:
            'Yes, later. Signing moves nothing by itself, but the spender can use the signature to take tokens up to the allowance.',
          zh:
            '可以，但不是在签的那一刻。被授权地址之后可以凭这个签名，拿走额度以内的代币。',
        },
        facts: ['spender', 'allowance', 'deadline'],
      };
    }
    const named = signInHost(snapshot);
    if (named) {
      return {
        text: {
          en: `Not by itself. It is a sign-in text for ${named}: it proves that you control this address and approves no transfer or allowance. If ${named} holds funds for you, whoever is signed in there may reach those.`,
          zh: `它本身不能。这是登录 ${named} 的文字，只证明你控制这个地址，不批准转账或授权。但如果你在 ${named} 里存有资产，登录的人可能动用那部分。`,
        },
        facts: ['kind', 'text'],
      };
    }
    return {
      text: {
        en:
          'Nothing moves when you sign, because it is not a transaction. Some signatures can be used to move assets later, so its content decides.',
        zh:
          '签的那一刻不会，因为它不是交易。但有些签名之后可以被用来转走资产，要看内容。',
      },
      facts: ['kind'],
    };
  },
  fields: () => ({
    text: {
      en:
        'The raw data on the left holds every field, exactly as it would be signed. A field you cannot explain is a reason not to sign.',
      zh:
        '左边的原始数据里有每一个字段，签的就是这些。有解释不了的字段，就有理由不签。',
    },
    facts: ['kind', 'network'],
  }),
  message: (snapshot) => {
    const named = signInHost(snapshot);
    return {
      text: named
        ? {
            en: `It asks to sign you in to ${named} with this address. The account, the one-time code and the times are part of the text on the left.`,
            zh: `它请求用这个地址登录 ${named}。账户、一次性验证码和时间都写在左边的原文里。`,
          }
        : {
            en:
              'It is not a standard sign-in text, so I cannot sum it up reliably. The full text on the left is exactly what is signed.',
            zh:
              '它不是标准的登录文字，我没法可靠地概括。左边的全文就是签名的内容。',
          },
      facts: ['text'],
    };
  },
  status: ({ status }) => {
    const word = i18n.t(
      `page.terminal.security.signaturesPage.status.${status}`
    );
    return {
      text: { en: `Its status is: ${word}.`, zh: `它现在的状态是：${word}。` },
    };
  },
};

/** What to do while the request can still be rejected. */
const BEFORE: Partial<Record<Topic, Text>> = {
  domain: {
    en:
      'Compare the address letter by letter with the one you meant to open. If it differs, reject the request.',
    zh: '请和你本来要打开的网址逐个字母比对，不一样就拒绝。',
  },
  spender: {
    en: 'If you do not know this address, reject the request.',
    zh: '如果你不认识这个地址，就拒绝。',
  },
  recipient: {
    en: 'If one character differs, reject the request.',
    zh: '有一个字符不同，就拒绝。',
  },
  amount: {
    en: 'If it is more than you need, reject it and ask for a smaller amount.',
    zh: '如果超过你需要的数量，就拒绝，再用更小的额度发起。',
  },
};
const BEFORE_ANY: Text = {
  en: 'If anything here is not what you meant to do, reject the request.',
  zh: '有任何一项不是你的本意，就拒绝。',
};
const DANGER: Text = {
  en: 'Do not sign this: one of the results above is marked as dangerous.',
  zh: '不要签：上面有一项结果被标为危险。',
};

const REVOKE: Text = {
  en:
    'It is already signed. If you do not trust the spender, revoke the allowance under Security, Approvals.',
  zh: '这笔已经签名。如果不信任被授权地址，请在「安全」的授权页撤销额度。',
};
const LEAVE: Text = {
  en:
    'It is already signed. If this was not the website you meant to use, sign out there and sign nothing more it asks for.',
  zh:
    '这笔已经签名。如果当时的网站不是你要用的，请在那里退出登录，也不要再签它发来的请求。',
};
const SENT: Text = {
  en:
    'It is already signed and cannot be taken back from here. Check its result in the activity of this address.',
  zh: '这笔已经签名，无法在这里撤回。请在这个地址的活动记录里查看结果。',
};
const AFTER: Record<ReviewScenario, Text> = {
  approve: REVOKE,
  permit: REVOKE,
  message: LEAVE,
  typedData: LEAVE,
  swap: SENT,
  send: SENT,
  other: {
    en:
      'It is already signed. If you did not mean to, check the activity and the approvals of this address.',
    zh: '这笔已经签名。如果不是你的本意，请检查这个地址的活动记录和授权。',
  },
};

const adviceFor = (
  { status, scenario, checks }: ReviewSnapshot,
  topic: Topic | undefined,
  facts: ReviewCheckId[]
): Text => {
  if (status === 'signed') return AFTER[scenario];
  if (UNSIGNED.includes(status)) {
    return {
      en:
        'This request was closed without a signature. There is nothing to do.',
      zh: '这笔请求没有签名就结束了，不需要处理。',
    };
  }
  if (status === 'sealed' || status === 'uncertain') {
    return {
      en:
        'It is not certain whether this was signed. Check the activity of this address before you try again.',
      zh:
        '不能确定这笔是否已经签名。再次尝试之前，请先查看这个地址的活动记录。',
    };
  }
  return checks.some(
    ({ id, level }) => level === 'danger' && facts.includes(id)
  )
    ? DANGER
    : (topic && BEFORE[topic]) ?? BEFORE_ANY;
};

/** For a question whose check found nothing to go by. */
const NOTHING_KNOWN: Answer = {
  text: {
    en:
      'The checks have no result on that for this request, so I cannot answer it. Go by the details on the left.',
    zh: '这笔请求没有这一项的检查结果，所以我回答不了。请以左边的数据为准。',
  },
};

/** For a question it has no words for. */
const everything = ({ checks }: ReviewSnapshot): Answer =>
  checks.length
    ? {
        text: {
          en:
            'I can only go by this request’s own data, so I cannot answer that. This is what the checks found.',
          zh:
            '我只能依据这笔请求自身的数据，所以回答不了这个问题。检查的结果如下。',
        },
        facts: checks.map(({ id }) => id),
      }
    : NOTHING_KNOWN;

export const mockReviewTransport: ReviewTransport = {
  ask: ({ snapshot, question, offered, language }) =>
    later(() => {
      const topic = offered ?? topicOf(question, snapshot.scenario);
      const covers = topic === 'fee' || topic === 'status' ? undefined : topic;
      const { text, facts = [] } =
        covers && !isAnswerable(covers, snapshot.checks)
          ? NOTHING_KNOWN
          : (topic ? ANSWERS[topic] : everything)(snapshot);
      return {
        text: say(text, language),
        facts,
        // A question about the fee or the status asks for no decision.
        advice:
          topic === 'fee' || topic === 'status'
            ? undefined
            : say(adviceFor(snapshot, topic, facts), language),
        covers,
      };
    }, ANSWER_DELAY_MS),

  notice: (language) => say(NOTICE, language),
};
