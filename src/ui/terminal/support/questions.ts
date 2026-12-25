import type { SupportRecord } from './records';

/**
 * The questions the conversation can offer. Each has its text in
 * `page.terminal.support.question`. An error, a notice or a question mark on
 * a page is known here by the question it raises, and by nothing else: what
 * it said is not kept.
 */
export const SUPPORT_QUESTIONS = [
  // Pages
  'totalDiffers',
  'tokenMissing',
  'noQuote',
  'slippage',
  'perpsDeposit',
  'perpsFees',
  'signatureMeaning',
  'revokeApproval',
  'dappConnect',
  'disconnectDapp',
  'gasTopUp',
  'gasTopUpMissing',
  'autoLock',
  'changeLanguage',
  // Errors, notices and question marks
  'rpcUnavailable',
  'settingNotSaved',
  'settingsNotLoaded',
  'dappChangeFailed',
  'independentAddress',
  'gasLoginFailed',
  'gasAccountFailed',
  'gasDepositFailed',
  'gasQuoteFailed',
  'gasWithdrawFailed',
  'gasWithdrawLimit',
  'gasVaultShort',
  'gasTooLow',
  'signaturesNotLoaded',
  'handoffExpired',
  'decisionUnknown',
  'simulationFailed',
  'actionUnknown',
  'gasEstimateFailed',
  'gasShort',
  'watchReceive',
  'safeReceive',
  'unknownHint',
  'unknownError',
  // A pasted picture
  'screenshotMeaning',
  // A chosen record
  'txPending',
  'txSpeedUp',
  'txFailed',
  'txFailedGas',
  'txDone',
  'approvalSafe',
] as const;

export type SupportQuestion = typeof SUPPORT_QUESTIONS[number];

/** No more than these are shown over the input at once. */
export const MAX_OFFERED = 3;

/** By page id, or by its section where the page has none of its own. */
const PAGE_QUESTIONS: Record<string, SupportQuestion[]> = {
  assets: ['totalDiffers', 'tokenMissing'],
  trade: ['noQuote', 'slippage'],
  perps: ['perpsDeposit', 'perpsFees'],
  security: ['signatureMeaning', 'revokeApproval'],
  dapps: ['dappConnect', 'disconnectDapp'],
  'more/gas-account': ['gasTopUp', 'gasTopUpMissing'],
  'more/connected-sites': ['disconnectDapp', 'dappConnect'],
  more: ['gasTopUp', 'autoLock', 'changeLanguage'],
};

const RECORD_QUESTIONS: Record<SupportRecord['status'], SupportQuestion[]> = {
  pending: ['txPending', 'txSpeedUp'],
  failed: ['txFailed', 'txFailedGas'],
  success: ['txDone'],
  active: ['approvalSafe', 'revokeApproval'],
  signed: ['signatureMeaning'],
};

export const recordQuestions = (record: SupportRecord | undefined) =>
  record ? RECORD_QUESTIONS[record.status] : [];

/**
 * They are about what is at hand, which no typed text can name: what a page
 * just said, or a pasted picture.
 */
const ABOUT_THE_MOMENT: SupportQuestion[] = [
  'unknownHint',
  'unknownError',
  'screenshotMeaning',
];
/** They are about a record, and mean nothing without one. */
const ABOUT_A_RECORD: SupportQuestion[] = [
  'txPending',
  'txSpeedUp',
  'txFailed',
  'txFailedGas',
  'txDone',
  'approvalSafe',
];

/**
 * The questions a typed text can be completed to: those that stand by
 * themselves, and those of the chosen record.
 */
export const typedQuestions = (record: SupportRecord | undefined) => {
  const ofRecord = recordQuestions(record);
  return SUPPORT_QUESTIONS.filter(
    (question) =>
      !ABOUT_THE_MOMENT.includes(question) &&
      (!ABOUT_A_RECORD.includes(question) || ofRecord.includes(question))
  );
};

/** What an answer leaves open, by the question it was about. */
const FOLLOW_UPS: Partial<Record<SupportQuestion, SupportQuestion[]>> = {
  totalDiffers: ['tokenMissing'],
  tokenMissing: ['totalDiffers'],
  noQuote: ['slippage'],
  slippage: ['noQuote'],
  perpsDeposit: ['perpsFees'],
  perpsFees: ['perpsDeposit'],
  signatureMeaning: ['revokeApproval'],
  revokeApproval: ['disconnectDapp'],
  approvalSafe: ['revokeApproval'],
  dappConnect: ['disconnectDapp'],
  disconnectDapp: ['revokeApproval'],
  dappChangeFailed: ['dappConnect'],
  gasTopUp: ['gasTopUpMissing'],
  gasLoginFailed: ['gasAccountFailed'],
  gasAccountFailed: ['gasTopUp'],
  gasDepositFailed: ['gasTopUpMissing'],
  gasQuoteFailed: ['gasTopUp'],
  gasWithdrawFailed: ['gasWithdrawLimit'],
  gasWithdrawLimit: ['gasVaultShort'],
  gasVaultShort: ['gasWithdrawLimit'],
  gasTooLow: ['gasWithdrawLimit'],
  gasShort: ['gasTopUp'],
  gasEstimateFailed: ['gasShort'],
  simulationFailed: ['gasEstimateFailed'],
  actionUnknown: ['signatureMeaning'],
  txPending: ['txSpeedUp', 'gasShort'],
  txSpeedUp: ['gasShort'],
  txFailed: ['txFailedGas', 'gasShort'],
  txFailedGas: ['gasShort'],
};

/**
 * The question worth asking next, once one was answered: the first it leaves
 * open that was not asked yet and can be asked of what is chosen.
 */
export const followUp = ({
  covered,
  record,
  asked,
}: {
  /** What the last answer was about. */
  covered?: SupportQuestion | null;
  record?: SupportRecord;
  asked: SupportQuestion[];
}) => {
  if (!covered) return undefined;
  const open = typedQuestions(record);
  return FOLLOW_UPS[covered]?.find(
    (question) => !asked.includes(question) && open.includes(question)
  );
};

/**
 * All that is on offer now, the most telling first: what the user clicked to
 * get here, the chosen record, what the pages just said, then the open page.
 *
 * A question is offered on arriving, or when something new raises it. One
 * that was asked, or that was on offer when a message went and was passed
 * over, does not come back by itself.
 */
export const offeredQuestions = ({
  clicked,
  record,
  hints,
  pageId,
  asked,
  passed,
}: {
  clicked: SupportQuestion | null;
  record?: SupportRecord;
  hints: SupportQuestion[];
  pageId: string;
  /** Not offered again, unless the user clicks for it again. */
  asked: SupportQuestion[];
  /** On offer when a message went: the same holds for them. */
  passed: SupportQuestion[];
}) => {
  const others = [
    ...recordQuestions(record),
    ...hints,
    ...(PAGE_QUESTIONS[pageId] ?? PAGE_QUESTIONS[pageId.split('/')[0]] ?? []),
  ].filter(
    (question) => !asked.includes(question) && !passed.includes(question)
  );
  return [...new Set([...(clicked ? [clicked] : []), ...others])];
};
