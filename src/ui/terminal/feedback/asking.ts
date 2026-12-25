import type { MessageArgsProps as ArgsProps } from 'antd';
import i18n from 'i18next';
import type { SupportQuestion } from '../support/questions';

const questions = new WeakMap<object, SupportQuestion>();

/**
 * For a toast whose text does not say what failed, such as "Failed":
 * `message.error(asking('gasWithdrawFailed', t('global.failed')))`.
 */
export const asking = (question: SupportQuestion, content: string) => {
  const args: ArgsProps = { content };
  questions.set(args, question);
  return args;
};

/** Texts that say it themselves, also where shared code shows them. */
const KNOWN: [SupportQuestion, string[]][] = [
  ['rpcUnavailable', ['page.dashboard.recentConnection.rpcUnavailable']],
  [
    'gasLoginFailed',
    ['page.gasAccount.loginFailed', 'page.gasAccount.signTextInvalid'],
  ],
  [
    'gasDepositFailed',
    [
      'page.gasAccount.depositFailed',
      'page.gasAccount.depositPopup.depositFailed',
    ],
  ],
];

/** The question a toast raises, if it is known. */
export const questionOf = (args: ArgsProps) =>
  questions.get(args) ??
  KNOWN.find(([, keys]) =>
    keys.some((key) => i18n.t(key) === args.content)
  )?.[0];
