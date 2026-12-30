import type { TFunction } from 'i18next';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import type { ReviewCheckLevel } from '../../../review/reviewChecks';
import {
  formatAddressWithAlias,
  getApproveSummary,
  getTxActionTitle,
  readHistoryTokenSymbol,
  resolveTxActionKind,
} from '../components/History/historyFormatters';

export type HistoryReviewCheckId =
  | 'status'
  | 'scam'
  | 'approval'
  | 'counterparty'
  | 'gas'
  | 'value';

export type HistoryReviewCheck = {
  id: HistoryReviewCheckId;
  level: ReviewCheckLevel;
  result: string;
};

export type HistoryReviewTopic =
  | 'summary'
  | 'failed'
  | 'scam'
  | 'approval'
  | 'revoke'
  | 'counterparty'
  | 'gas'
  | 'next';

export type HistoryReviewContext = {
  chainName: string;
  chainEnum?: string;
  nativeSymbol: string;
  trustedAddresses: Set<string>;
  resolveAlias: (address?: string | null) => string;
};

export type HistoryReviewAnswer = {
  text: string;
  advice?: string;
  facts: HistoryReviewCheck[];
};

const KEY = 'page.terminal.assets.txReview';
const HIGH_GAS_USD_THRESHOLD = 50;

const describeFlows = (tx: TxHistoryItemRow): string => {
  const parts: string[] = [];
  for (const item of tx.receives || []) {
    const sym = readHistoryTokenSymbol(item.token, item.token_id);
    parts.push(`+${formatTokenAmount(Math.abs(item.amount))} ${sym}`);
  }
  for (const item of tx.sends || []) {
    const sym = readHistoryTokenSymbol(item.token, item.token_id);
    parts.push(`-${formatTokenAmount(Math.abs(item.amount))} ${sym}`);
  }
  return parts.join(', ');
};

/** 对已上链历史交易执行本地确定性安全核查（纯只读，无外部依赖） */
export const evaluateHistoryTxChecks = (
  tx: TxHistoryItemRow,
  ctx: HistoryReviewContext,
  t: TFunction
): HistoryReviewCheck[] => {
  const checks: HistoryReviewCheck[] = [];
  const kind = resolveTxActionKind(tx, ctx.chainEnum);
  const approve = getApproveSummary(tx);
  const isFailed = tx.tx?.status === 0;

  // 1. 执行状态核查
  checks.push({
    id: 'status',
    level: isFailed ? 'warn' : 'ok',
    result: isFailed
      ? t(`${KEY}.checkResult.statusFailed`)
      : t(`${KEY}.checkResult.statusOk`),
  });

  // 2. 诈骗与灰尘投毒核查
  if (tx.is_scam) {
    checks.push({
      id: 'scam',
      level: 'danger',
      result: t(`${KEY}.checkResult.scamFlagged`),
    });
  } else if (tx.is_small_tx) {
    checks.push({
      id: 'scam',
      level: 'warn',
      result: t(`${KEY}.checkResult.dustFlagged`),
    });
  } else {
    checks.push({
      id: 'scam',
      level: 'ok',
      result: t(`${KEY}.checkResult.scamClear`),
    });
  }

  // 3. 授权额度风险核查（仅授权/撤销类交易展示）
  if (approve) {
    if (approve.isRevoke) {
      checks.push({
        id: 'approval',
        level: 'ok',
        result: t(`${KEY}.checkResult.approvalRevoke`, {
          symbol: approve.symbol,
        }),
      });
    } else if (approve.isUnlimited) {
      checks.push({
        id: 'approval',
        level: 'warn',
        result: t(`${KEY}.checkResult.approvalUnlimited`, {
          symbol: approve.symbol,
        }),
      });
    } else {
      checks.push({
        id: 'approval',
        level: 'ok',
        result: t(`${KEY}.checkResult.approvalBounded`, {
          amount: formatTokenAmount(approve.amount),
          symbol: approve.symbol,
        }),
      });
    }
  }

  // 4. 对手方 / 协议信任核查
  const protocolName = tx.project_item?.name || '';
  const counterpartyAddr =
    kind === 'receive'
      ? tx.other_addr || tx.tx?.from_addr || ''
      : kind === 'approve' || kind === 'revoke'
      ? approve?.spender || tx.other_addr || ''
      : tx.other_addr || tx.tx?.to_addr || '';
  const normalizedCounterparty = counterpartyAddr.toLowerCase();
  const alias = ctx.resolveAlias(counterpartyAddr);
  const isTrusted = Boolean(
    normalizedCounterparty && ctx.trustedAddresses.has(normalizedCounterparty)
  );

  if (protocolName) {
    checks.push({
      id: 'counterparty',
      level: 'ok',
      result: t(`${KEY}.checkResult.counterpartyProtocol`, {
        name: protocolName,
      }),
    });
  } else if (isTrusted || alias) {
    const info = formatAddressWithAlias(counterpartyAddr, ctx.resolveAlias);
    checks.push({
      id: 'counterparty',
      level: 'ok',
      result: t(`${KEY}.checkResult.counterpartyTrusted`, {
        label: alias || info.shortAddress,
      }),
    });
  } else if (counterpartyAddr) {
    const info = formatAddressWithAlias(counterpartyAddr, ctx.resolveAlias);
    checks.push({
      id: 'counterparty',
      level: 'unknown',
      result: t(`${KEY}.checkResult.counterpartyUnknown`, {
        address: info.shortAddress,
      }),
    });
  }

  // 5. 网络手续费核查
  const ethGasFee = Number(tx.tx?.eth_gas_fee ?? 0);
  const usdGasFee = Number(tx.tx?.usd_gas_fee ?? 0);
  if (Number.isFinite(ethGasFee) && ethGasFee > 0) {
    const feeText =
      Number.isFinite(usdGasFee) && usdGasFee > 0
        ? `${formatTokenAmount(ethGasFee)} ${
            ctx.nativeSymbol
          } (${formatUsdValue(usdGasFee)})`
        : `${formatTokenAmount(ethGasFee)} ${ctx.nativeSymbol}`;
    const isHighGas =
      Number.isFinite(usdGasFee) && usdGasFee >= HIGH_GAS_USD_THRESHOLD;
    checks.push({
      id: 'gas',
      level: isHighGas ? 'warn' : 'ok',
      result: isHighGas
        ? t(`${KEY}.checkResult.gasHigh`, { fee: feeText })
        : t(`${KEY}.checkResult.gasNormal`, { fee: feeText }),
    });
  }

  // 6. 资产变动摘要
  const flowsText = describeFlows(tx);
  checks.push({
    id: 'value',
    level: 'ok',
    result: flowsText
      ? t(`${KEY}.checkResult.valueChanged`, { flows: flowsText })
      : t(`${KEY}.checkResult.valueNone`),
  });

  return checks;
};

/** 汇总所有核查项的最高风险等级 */
export const computeHistoryVerdict = (
  checks: HistoryReviewCheck[]
): ReviewCheckLevel => {
  if (checks.some((c) => c.level === 'danger')) {
    return 'danger';
  }
  if (checks.some((c) => c.level === 'warn')) {
    return 'warn';
  }
  if (checks.length > 0 && checks.every((c) => c.level === 'ok')) {
    return 'ok';
  }
  return 'unknown';
};

/** 生成审核面板首条解读气泡 */
export const buildHistoryVerdictSummary = (
  checks: HistoryReviewCheck[],
  tx: TxHistoryItemRow,
  ctx: HistoryReviewContext,
  t: TFunction
): string => {
  const kind = resolveTxActionKind(tx, ctx.chainEnum);
  const title = getTxActionTitle(tx, kind);
  const verdict = computeHistoryVerdict(checks);
  const flows = describeFlows(tx);

  if (verdict === 'danger') {
    return t(`${KEY}.summaryDanger`, { title, chain: ctx.chainName });
  }
  if (verdict === 'warn') {
    const warnCount = checks.filter((c) => c.level === 'warn').length;
    return t(`${KEY}.summaryWarn`, {
      title,
      chain: ctx.chainName,
      count: warnCount,
    });
  }
  if (flows) {
    return t(`${KEY}.summaryOkFlows`, {
      title,
      chain: ctx.chainName,
      flows,
    });
  }
  return t(`${KEY}.summaryOk`, { title, chain: ctx.chainName });
};

/** 按当前交易特征动态推荐快捷提问列表 */
export const getSuggestedHistoryQuestions = (
  tx: TxHistoryItemRow,
  checks: HistoryReviewCheck[],
  askedTopics: HistoryReviewTopic[]
): HistoryReviewTopic[] => {
  const approve = getApproveSummary(tx);
  const candidates: HistoryReviewTopic[] = ['summary'];

  if (tx.tx?.status === 0) {
    candidates.push('failed', 'gas');
  }
  if (tx.is_scam || tx.is_small_tx) {
    candidates.push('scam');
  }
  if (approve && !approve.isRevoke) {
    candidates.push('approval', 'revoke');
  }
  if (checks.some((c) => c.id === 'counterparty')) {
    candidates.push('counterparty');
  }
  if (!candidates.includes('gas') && checks.some((c) => c.id === 'gas')) {
    candidates.push('gas');
  }
  candidates.push('next');

  const askedSet = new Set(askedTopics);
  return candidates.filter((topic) => !askedSet.has(topic)).slice(0, 4);
};

const TOPIC_KEYWORDS: Array<[HistoryReviewTopic, RegExp]> = [
  ['scam', /scam|phish|dust|poison|fake|malicious|诈骗|钓鱼|灰尘|投毒|假币/i],
  ['revoke', /revoke|cancel approval|undo|撤销|取消授权|收回/i],
  ['approval', /approv|allowance|unlimited|spender|授权|额度|无限/i],
  ['failed', /fail|revert|error|why.*fail|失败|报错|回滚/i],
  ['gas', /gas|fee|cost|charge|手续费|矿工费|扣费/i],
  [
    'counterparty',
    /who|address|contract|protocol|sender|recipient|对方|地址|合约|协议|谁/i,
  ],
  ['next', /next|do|advice|check|suggest|safe|下一步|建议|怎么办|安全吗/i],
  ['summary', /what|explain|summary|happen|did|做了什么|解释|总结|含义/i],
];

const detectTopic = (question: string): HistoryReviewTopic => {
  for (const [topic, regex] of TOPIC_KEYWORDS) {
    if (regex.test(question)) {
      return topic;
    }
  }
  return 'summary';
};

/** 根据交易事实和核查项生成结构化回答（纯本地事实依据，绝不杜撰结论） */
export const answerHistoryTxQuestion = (
  question: string,
  offeredTopic: HistoryReviewTopic | undefined,
  tx: TxHistoryItemRow,
  checks: HistoryReviewCheck[],
  ctx: HistoryReviewContext,
  t: TFunction
): HistoryReviewAnswer => {
  const topic = offeredTopic ?? detectTopic(question);
  const kind = resolveTxActionKind(tx, ctx.chainEnum);
  const title = getTxActionTitle(tx, kind);
  const approve = getApproveSummary(tx);
  const pickFacts = (...ids: HistoryReviewCheckId[]) =>
    checks.filter((c) => ids.includes(c.id));

  switch (topic) {
    case 'failed': {
      const isFailed = tx.tx?.status === 0;
      return {
        text: isFailed
          ? t(`${KEY}.answer.failedYes`, { title, chain: ctx.chainName })
          : t(`${KEY}.answer.failedNo`, { title, chain: ctx.chainName }),
        advice: isFailed ? t(`${KEY}.advice.failed`) : undefined,
        facts: pickFacts('status', 'gas'),
      };
    }
    case 'scam': {
      return {
        text: tx.is_scam
          ? t(`${KEY}.answer.scamYes`)
          : tx.is_small_tx
          ? t(`${KEY}.answer.dustYes`)
          : t(`${KEY}.answer.scamNo`),
        advice:
          tx.is_scam || tx.is_small_tx ? t(`${KEY}.advice.scam`) : undefined,
        facts: pickFacts('scam', 'counterparty'),
      };
    }
    case 'approval': {
      if (!approve) {
        return {
          text: t(`${KEY}.answer.approvalNone`),
          facts: pickFacts('value', 'counterparty'),
        };
      }
      return {
        text: approve.isRevoke
          ? t(`${KEY}.answer.approvalRevoked`, { symbol: approve.symbol })
          : approve.isUnlimited
          ? t(`${KEY}.answer.approvalUnlimited`, { symbol: approve.symbol })
          : t(`${KEY}.answer.approvalBounded`, {
              amount: formatTokenAmount(approve.amount),
              symbol: approve.symbol,
            }),
        advice: approve.isUnlimited ? t(`${KEY}.advice.revoke`) : undefined,
        facts: pickFacts('approval', 'counterparty'),
      };
    }
    case 'revoke': {
      return {
        text:
          approve && !approve.isRevoke
            ? t(`${KEY}.answer.revokeGuide`, { symbol: approve.symbol })
            : t(`${KEY}.answer.revokeNotNeeded`),
        advice:
          approve && !approve.isRevoke ? t(`${KEY}.advice.revoke`) : undefined,
        facts: pickFacts('approval', 'counterparty'),
      };
    }
    case 'counterparty': {
      return {
        text: t(`${KEY}.answer.counterparty`),
        advice: checks.some(
          (c) => c.id === 'counterparty' && c.level === 'unknown'
        )
          ? t(`${KEY}.advice.counterparty`)
          : undefined,
        facts: pickFacts('counterparty', 'scam'),
      };
    }
    case 'gas': {
      const hasGas = checks.some((c) => c.id === 'gas');
      return {
        text: hasGas
          ? tx.tx?.status === 0
            ? t(`${KEY}.answer.gasFailed`)
            : t(`${KEY}.answer.gasPaid`)
          : t(`${KEY}.answer.gasNone`),
        facts: pickFacts('gas', 'status'),
      };
    }
    case 'next': {
      const verdict = computeHistoryVerdict(checks);
      return {
        text:
          verdict === 'danger'
            ? t(`${KEY}.answer.nextDanger`)
            : verdict === 'warn'
            ? t(`${KEY}.answer.nextWarn`)
            : t(`${KEY}.answer.nextOk`),
        advice:
          approve && !approve.isRevoke
            ? t(`${KEY}.advice.revoke`)
            : tx.is_scam || tx.is_small_tx
            ? t(`${KEY}.advice.scam`)
            : undefined,
        facts: checks.filter((c) => c.level !== 'ok').length
          ? checks.filter((c) => c.level !== 'ok')
          : pickFacts('status', 'scam'),
      };
    }
    case 'summary':
    default: {
      const flows = describeFlows(tx);
      return {
        text: flows
          ? t(`${KEY}.answer.summaryFlows`, {
              title,
              chain: ctx.chainName,
              flows,
            })
          : t(`${KEY}.answer.summaryPlain`, {
              title,
              chain: ctx.chainName,
            }),
        facts: pickFacts('status', 'value', 'counterparty'),
      };
    }
  }
};
