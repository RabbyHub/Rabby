import { linkedPage, linkedPlace } from '../support/pages';
import type { SupportQuestion } from '../support/questions';
import type { SupportRecord } from '../support/records';
import type { SupportReply } from '../support/supportTransport';
import { say } from './shared';
import type { Text } from './shared';

type Answer = Text & {
  /**
   * The pages it is done on, or the spots inside them. A page that is not
   * built is said to be so.
   */
  pages?: string[];
};

const GAS_ACCOUNT = ['more/gas-account'];
const WITHDRAW = ['more/gas-account#withdraw'];
const PENDING = ['assets#pending'];
const RECEIVE = ['assets#receive'];
const CONNECTED = ['more/connected-sites'];
const SIGNATURES = ['security/signatures'];
const APPROVALS = ['security/approvals'];

const ANSWERS: Record<SupportQuestion, Answer> = {
  totalDiffers: {
    en:
      'Apps cover different tokens and DeFi positions and take prices from different sources, so totals differ. Find the token or protocol that does not match first: it is either not covered or priced differently.',
    zh:
      '各家收录的代币、DeFi 仓位和价格来源不同，总资产会有差别。先找出是哪个代币或协议对不上，再看是没收录还是价格不同。',
    pages: ['assets'],
  },
  tokenMissing: {
    en:
      'It may have just arrived, be too small to be listed, or not be covered yet. Refresh the assets page first. If it is still missing, check the balance on a block explorer: if it is there, your asset is safe.',
    zh:
      '可能是刚到账还没同步、金额太小没列出来，或者还没被收录。先刷新资产页；还是没有，就去区块浏览器查余额，链上有就说明资产还在。',
    pages: ['assets'],
  },
  noQuote: {
    en:
      'Usually there is too little liquidity, the amount is too small to cover the fees, or the network is not supported. Try another amount, token or network.',
    zh:
      '常见原因是流动性不足、金额太小不够付手续费，或者这条链不支持。换个金额、代币或网络再试。',
    pages: ['trade/swap'],
  },
  slippage: {
    en:
      'Automatic slippage is enough for major tokens. A higher one goes through more easily, but you may receive less. If a token needs a very high one, check whether it taxes transfers.',
    zh:
      '主流代币用自动滑点一般就够。滑点越高越容易成交，但换到的可能更少。如果某个代币要求很高的滑点，先确认它有没有转账税。',
    pages: ['trade/swap'],
  },
  perpsDeposit: {
    en:
      'On the Perps page choose Deposit, pick the token and the amount, then confirm. You can open a position once the deposit has arrived.',
    zh: '在合约页点「入金」，选好代币和金额后确认。到账后就能开仓。',
    pages: ['perps'],
  },
  perpsFees: {
    en:
      'Orders pay a trading fee, and open positions pay or receive funding. The order form shows the current figures.',
    zh:
      '下单收交易手续费，持仓期间还会收付资金费，具体数值以下单页显示的为准。',
    pages: ['perps'],
  },
  signatureMeaning: {
    en:
      'A signature either sends a transaction or signs a message. Messages are often used to sign in, but some of them, such as Permit, allow others to spend your tokens. Check the website, the action and the amount first, and reject what you do not understand.',
    zh:
      '签名分两种：一种是发起交易，一种是签消息。签消息常用于登录，但像 Permit 这样的消息也能让别人动用你的代币。签之前看清网站、操作和金额，看不懂就先拒绝。',
    pages: SIGNATURES,
  },
  revokeApproval: {
    en:
      'Find the token and the app on the approvals page and revoke it. This is an onchain transaction and costs gas. Disconnecting a website does not revoke its approvals.',
    zh:
      '在授权页找到对应的代币和应用，点撤销。撤销是一笔链上交易，需要付 Gas。只断开网站连接，授权不会失效。',
    pages: APPROVALS,
  },
  dappConnect: {
    en:
      'Refresh the website, then check that Rabby is unlocked and that the network it uses is supported. If that does not help, disconnect the website and connect it again.',
    zh:
      '先刷新网站，再确认 Rabby 已解锁、网站用的网络受支持。还是不行，就断开这个网站，重新连接一次。',
    pages: CONNECTED,
  },
  disconnectDapp: {
    en:
      'Select the website under connected Dapps and choose Disconnect. Approvals you gave onchain stay in effect and have to be revoked separately.',
    zh:
      '在已连接网站里选中它，点「断开」。之前给过的链上授权仍然有效，需要另外撤销。',
    pages: CONNECTED,
  },
  gasTopUp: {
    en:
      'On the Gas Account page choose the token and the amount to pay, then confirm. Once it arrives, the balance can pay gas on supported networks.',
    zh:
      '在 Gas Account 页选好支付的代币和金额，然后确认。到账后，就能用余额支付受支持网络的 Gas。',
    pages: GAS_ACCOUNT,
  },
  gasTopUpMissing: {
    en:
      'A top-up waits for the network, and longer when it crosses networks. Check its status in the Gas Account records. If the transaction succeeded but the balance has not changed, attach it and ask again.',
    zh:
      '充值要等链上确认，跨链的会更久。先在 Gas Account 的记录里看状态。如果交易已经成功、余额却没变，把那笔交易附上再问。',
    pages: GAS_ACCOUNT,
  },
  autoLock: {
    en:
      'Choose a time under auto lock. The wallet locks itself after that long without use.',
    zh: '在自动锁定里选一个时长，超过这个时间没有操作，钱包就会自动锁定。',
    pages: ['more/auto-lock'],
  },
  changeLanguage: {
    en:
      'Use the language icon at the top of this conversation, or the language settings. It changes the whole extension.',
    zh: '点对话顶部的语言图标，或者去语言设置里改。整个插件会一起切换。',
    pages: ['more/language'],
  },
  rpcUnavailable: {
    en:
      'The custom RPC you set for this network did not answer. The network was switched, but the website may fail to read data. Change the RPC in the Rabby extension, or go back to the default.',
    zh:
      '你给这条链设置的自定义 RPC 没有响应。网络已经切过去了，但网站可能读不到数据。可以在 Rabby 插件里换一个 RPC，或恢复默认。',
  },
  settingNotSaved: {
    en:
      'The wallet did not save the setting. Choose it again. If it still fails, refresh the page and check that Rabby is unlocked.',
    zh:
      '钱包没能保存这项设置。再选一次；还是失败就刷新页面，并确认 Rabby 没有锁定。',
  },
  settingsNotLoaded: {
    en:
      'The current settings could not be read from the wallet. Try again, or refresh the page.',
    zh: '没能从钱包读到当前设置。点重试，或者刷新页面。',
  },
  dappChangeFailed: {
    en:
      'The connection may have changed in the meantime, or the wallet did not answer. Refresh the page to see how it stands, then try again.',
    zh:
      '可能是操作期间连接有变化，也可能是钱包没有响应。先刷新页面看看当前状态，再试一次。',
    pages: CONNECTED,
  },
  independentAddress: {
    en:
      'When it is on, each website can use its own address, and switching your main address does not affect them. Turning it off clears those choices, and every website follows the current address.',
    zh:
      '打开后，每个网站可以各用一个地址，切换主地址不会影响它们。关闭后，单独选过的地址会清空，所有网站都跟随当前地址。',
    pages: CONNECTED,
  },
  gasLoginFailed: {
    en:
      'Logging in takes a signed message. It fails when the signature is cancelled, a hardware wallet is not connected, or the network is unstable. It costs no gas, so you can just try again.',
    zh:
      '登录需要签一条消息。取消签名、硬件钱包没连上或网络不稳都会失败。这一步不花 Gas，直接再试就行。',
    pages: GAS_ACCOUNT,
  },
  gasAccountFailed: {
    en:
      'Either its data could not be read, or it cannot pay on this network or for this transaction. Your balance is not affected. Refresh, or pay gas with the network’s own token for now.',
    zh:
      '可能是没读到它的数据，也可能是这条链或这笔交易不支持用它付。余额不受影响。刷新再试，或者先用原生代币付 Gas。',
    pages: GAS_ACCOUNT,
  },
  gasDepositFailed: {
    en:
      'The signature may have been cancelled, the balance or gas may be short, or the quote expired. Check the records for a top-up still in progress before you retry, so that you do not pay twice.',
    zh:
      '可能是签名被取消、余额或 Gas 不够，或者报价过期了。重试前先看记录里有没有处理中的充值，避免重复付款。',
    pages: GAS_ACCOUNT,
  },
  gasQuoteFailed: {
    en:
      'No quote came back for this token, because of low liquidity or the network. Try another token or amount.',
    zh:
      '没拿到这个代币的报价，可能是流动性不足，也可能是网络问题。换个代币或金额再试。',
  },
  gasWithdrawFailed: {
    en:
      'The limit or the balance may have just changed, or the network failed. Check the records for a new withdrawal before you try again.',
    zh:
      '可能是额度或余额刚有变化，也可能是网络问题。先看记录里有没有新的提现，再决定要不要重试。',
    pages: WITHDRAW,
  },
  gasWithdrawLimit: {
    en:
      'For risk control, how much you can withdraw to a network depends on how much you deposited from it. A network you never deposited from may not be available.',
    zh:
      '出于风控，每条链能提多少，取决于你从这条链充值过多少。没充值过的网络可能选不了。',
    pages: WITHDRAW,
  },
  gasVaultShort: {
    en:
      'The funds set aside for withdrawals on this network are short for now. Your balance is not affected. Choose another network or try later.',
    zh:
      '这条链上用来付提现的资金暂时不够，你的余额没有变少。换一条链，或者过一会儿再试。',
    pages: WITHDRAW,
  },
  gasTooLow: {
    en:
      'The network fee is taken from the amount you withdraw, and it is not enough to cover it. Choose a network with a lower fee, or withdraw more later.',
    zh:
      '提现要从金额里扣网络费，现在的金额不够扣。换一条网络费更低的链，或者等余额多一些再提。',
    pages: WITHDRAW,
  },
  signaturesNotLoaded: {
    en:
      'The requests could not be read from the wallet. Try again. Nothing gets signed because of this.',
    zh: '没能从钱包读到签名请求。点重试就行，这不会让任何请求被签名。',
    pages: SIGNATURES,
  },
  handoffExpired: {
    en:
      'The link no longer works: the request was handled or timed out. Look for it among the signature requests, or start again on the website.',
    zh:
      '这个链接已经失效，可能是请求处理过了，也可能是超时。先在签名请求里找一下，找不到就回网站重新发起。',
    pages: SIGNATURES,
  },
  decisionUnknown: {
    en:
      'Your choice was submitted, but its result could not be confirmed. Do not repeat it yet: check the latest status of the request.',
    zh:
      '你的操作已经提交，但没能确认结果。先别重复操作，看一下这条请求的最新状态。',
    pages: SIGNATURES,
  },
  simulationFailed: {
    en:
      'The transaction would probably fail as things stand, or the simulation is not available. Either way its effect on your assets is unknown. Unless you know why, reject it.',
    zh:
      '要么这笔交易按现在的情况很可能会失败，要么模拟服务暂时不可用。两种情况都看不到资产会怎么变。不清楚原因的话，建议先拒绝。',
  },
  actionUnknown: {
    en:
      'The contract is not known, or the call is an unusual one. That does not make it safe. If you are not sure what it does, reject it.',
    zh:
      '可能是没有收录这个合约，也可能是少见的操作。识别不出不代表安全，不确定就先拒绝。',
  },
  gasEstimateFailed: {
    en:
      'The network did not answer, or the transaction itself would fail. Reload and try again. If it keeps failing, do not sign it.',
    zh:
      '可能是节点没响应，也可能是这笔交易本身会失败。刷新重试；一直不行就先别签。',
  },
  gasShort: {
    en:
      'Gas is paid in the network’s own token. Send some of it to this address, or pay with Gas Account where it is supported.',
    zh:
      'Gas 要用这条链的原生代币付。可以转一些进来，或者在支持的网络上改用 Gas Account。',
    pages: GAS_ACCOUNT,
  },
  watchReceive: {
    en:
      'It can receive, but this wallet has no key for a watch-only address and cannot move what arrives. Use it only if you hold its key elsewhere.',
    zh:
      '能收，但观察地址在这个钱包里没有私钥，收到的资产动不了。只有确定私钥在你手里时，才用它收款。',
    pages: RECEIVE,
  },
  safeReceive: {
    en:
      'A Safe is a contract and exists only on the networks it was deployed to. Receive only on the networks listed: what is sent elsewhere may be out of reach.',
    zh:
      'Safe 地址是合约，只在部署过的链上存在。请只在列出的链上收款，转到别的链可能取不出来。',
    pages: RECEIVE,
  },
  unknownHint: {
    en:
      'I cannot see what the message said. Send me its text and I will explain it.',
    zh: '我看不到那条提示的原文。把上面的内容发给我，我再解释。',
  },
  unknownError: {
    en:
      'I only know that a step failed, not why. Tell me what you were doing and what the message said. If it was about a transaction, attach it.',
    zh:
      '我只知道刚才有一步没成功，看不到原因。说说当时在做什么、提示写了什么；和交易有关的话，把那笔交易附上。',
  },
  screenshotMeaning: {
    en:
      'I have the picture. Tell me what you were doing and what you expected to see instead, and I will go from there.',
    zh: '图片收到了。再说说当时在做什么、本来想看到什么，我接着帮你看。',
  },
  txPending: {
    en:
      'It was sent and is waiting for the network, usually because its gas is low or the network is busy. It also waits for any earlier transaction of this address on the same network.',
    zh:
      '交易已经发出，在等网络确认，通常是 Gas 给低了或网络拥堵。同一地址在这条链上有更早的交易没确认时，它也会跟着等。',
    pages: PENDING,
  },
  txSpeedUp: {
    en:
      'Yes, in the transaction history of the Rabby extension. Speeding up sends it again with more gas. Cancelling replaces it with an empty transaction, costs gas too, and does nothing if the first one is confirmed before it.',
    zh:
      '可以，在 Rabby 插件的交易记录里操作。加速是用更高的 Gas 重发；取消是用一笔空交易顶替它，也要付 Gas，如果原交易先确认，取消就不生效。',
    pages: PENDING,
  },
  txFailed: {
    en:
      'Common causes are a slippage set too low, a price that moved, a missing approval or balance, and a gas limit that is too low. A failed transaction does not move the tokens in it. Fix the cause and try again.',
    zh:
      '常见原因是滑点太小、价格变动、授权或余额不足，或者 Gas 上限不够。失败的交易不会转走里面的代币，调整后可以再试。',
  },
  txFailedGas: {
    en:
      'Yes, once it is onchain: the network charges for running it even when it fails. One that never got onchain costs nothing.',
    zh: '上了链就会扣：执行失败也要付网络费。没能上链的不扣。',
  },
  txDone: {
    en:
      'The record shows its result: a minus is what left your address and a plus is what came in.',
    zh: '记录里列的就是结果：减号是转出的，加号是转入的。',
  },
  approvalSafe: {
    en:
      'An approval lets the app move this token without asking you again. Revoke it if it is marked as risky, is unlimited, or is for an app you no longer use.',
    zh:
      '有了授权，对方不用再问你就能动用这个代币。标了风险、额度无限，或者应用已经不用了的，建议撤销。',
    pages: APPROVALS,
  },
};

/** For typed questions. The first that matches answers. */
const TOPICS: [SupportQuestion, RegExp][] = [
  ['changeLanguage', /language|语言|語言/i],
  ['autoLock', /auto.?lock|自动锁|自動鎖/i],
  ['revokeApproval', /revoke|approval|allowance|撤销|撤銷|取消授权|授权|授權/i],
  ['disconnectDapp', /disconnect|断开|斷開/i],
  ['dappConnect', /connect|连不上|连接|連接/i],
  ['gasWithdrawLimit', /withdraw.*limit|提现.*额度|提現.*額度/i],
  [
    'gasTopUpMissing',
    /(top.?up|deposit).*(missing|arriv)|充值.*(没|未|沒).*到/i,
  ],
  ['gasTopUp', /top.?up|gas account|充值/i],
  ['gasShort', /(insufficient|not enough).*gas|gas.*(不足|不够|不夠)/i],
  ['slippage', /slippage|滑点|滑點/i],
  ['noQuote', /quote|报价|報價/i],
  [
    'perpsFees',
    /(perps|funding).*(fee|rate)|资金费|資金費|合约.*(手续费|费用)/i,
  ],
  ['perpsDeposit', /perps|合约.*(充|入)|入金/i],
  [
    'tokenMissing',
    /(token|asset).*(missing|show|gone)|代币.*(没|不见|不显示)/i,
  ],
  ['totalDiffers', /total|net worth|总资产|總資產/i],
  ['signatureMeaning', /sign|签名|簽名/i],
];

/** For questions about where something is. */
const PLACES: [string, RegExp][] = [
  ['more/gas-account', /gas.?account|gas 账户|gas 賬戶/i],
  ['more/language', /language|语言|語言/i],
  ['more/currency', /currency|货币|貨幣|计价|人民币|美元/i],
  ['more/auto-lock', /auto.?lock|自动锁|自動鎖/i],
  ['more/connected-sites', /connected|连接的|已连接|已連接/i],
  ['more/networks', /networks?\b|rpc|网络|網絡/i],
  ['security/approvals', /approval|allowance|授权|授權/i],
  ['security/signatures', /signature|签名|簽名/i],
  ['trade/bridge', /bridge|跨链|跨鏈/i],
  ['trade/swap', /swap|兑换|兌換|闪兑/i],
  ['perps', /perps|合约|合約/i],
  ['dapps', /dapps?\b|网站|網站/i],
  ['assets', /assets?|portfolio|资产|資產|余额|餘額/i],
];
const WHERE = /where|how (do|can) i (open|find|get to)|在哪|哪里|哪裡|哪儿|怎么(找|打开|进入|去)/i;
const ABOUT_TRANSACTION = /(transaction|\btx\b|swap|transfer|交易|转账|轉賬).*(fail|stuck|pending|not confirm|失败|失敗|卡住|没到|没确认|未确认)/i;

const HERE: Text = {
  en: 'You can open it from here.',
  zh: '从这里就能打开。',
};
const NOT_BUILT: Text = {
  en: 'This page is not in the terminal yet. For now, use the Rabby extension.',
  zh: '安全终端里还没有这个页面，先在 Rabby 插件里操作。',
};
/** Asked for by name, a person takes over. */
const WANTS_PERSON = /\bhuman\b|real person|live (agent|support)|人工|真人|客服/i;
const HANDOFF: Text = {
  en:
    'I cannot answer this one, so I am passing the conversation on to human support.',
  zh: '这个问题我答不上来，现在为你转接人工客服。',
};
const NEED_RECORD: Text = {
  en: 'To find the cause I need to know which transaction it is:',
  zh: '要看原因，得先知道是哪一笔交易：',
};
const RECORD_LABEL: Text = {
  en: 'The transaction in question',
  zh: '你说的那笔交易',
};

const replyWith = (
  text: Text,
  pages: string[] | undefined,
  language: string,
  record?: SupportRecord
): SupportReply => {
  const missing = pages?.some((id) => !linkedPlace(id));
  return {
    content: [
      record && [record.title, record.chain].filter(Boolean).join(' · '),
      say(text, language),
      missing && say(NOT_BUILT, language),
    ]
      .filter(Boolean)
      .join('\n'),
    pages,
  };
};

/** The answer to one of the questions, which it says it covers. */
const answerTo = (
  topic: SupportQuestion,
  language: string,
  record?: SupportRecord
): SupportReply => {
  const answer = ANSWERS[topic];
  return {
    ...replyWith(answer, answer.pages, language, record),
    covers: topic,
  };
};

/**
 * The whole answer at once. Where there is none, or where the user asks for
 * a person, it says so and hands the session over.
 */
export const answerSupport = ({
  content,
  question,
  record,
  pictured,
  language,
}: {
  content: string;
  question?: SupportQuestion;
  record?: SupportRecord;
  /** A picture came with it. What it shows is not looked at. */
  pictured?: boolean;
  language: string;
}): SupportReply => {
  const handoff = { content: say(HANDOFF, language), handoff: true };
  if (!question && WANTS_PERSON.test(content)) return handoff;
  if (!question && WHERE.test(content)) {
    const place = PLACES.find(([, pattern]) => pattern.test(content));
    if (place) {
      const built = Boolean(linkedPage(place[0]));
      return built
        ? replyWith(HERE, [place[0]], language)
        : { content: say(NOT_BUILT, language) };
    }
  }
  if (!question && ABOUT_TRANSACTION.test(content)) {
    if (!record) {
      return {
        content: say(NEED_RECORD, language),
        ask: { label: say(RECORD_LABEL, language) },
      };
    }
    return answerTo(
      record.status === 'pending' ? 'txPending' : 'txFailed',
      language,
      record
    );
  }
  const topic =
    question ??
    TOPICS.find(([, pattern]) => pattern.test(content))?.[0] ??
    (pictured ? 'screenshotMeaning' : undefined);
  if (!topic) return handoff;
  return answerTo(topic, language, record);
};
