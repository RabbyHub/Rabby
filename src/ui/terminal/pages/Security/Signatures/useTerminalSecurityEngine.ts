import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatSecurityEngineContext } from '@rabby-wallet/rabby-action';
import type { Result } from '@rabby-wallet/rabby-security-engine';
import {
  defaultRules,
  Level,
} from '@rabby-wallet/rabby-security-engine/dist/rules';
import type { RuleConfig } from '@rabby-wallet/rabby-security-engine/dist/rules';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import { findChainByID, getEthChain } from '@/utils/chain';
import { getSecurityRuleKey } from '@/ui/state/securityEngineScope';
import { getTimeSpan } from '@/ui/utils/time';
import { useWallet } from '@/ui/utils/WalletContext';
import {
  getActionSecurityGate,
  hasActionSecurityError,
} from '@/ui/views/Approval/components/SecurityEngine/actionSecurity';
import type { ActionSecurityGroup } from '@/ui/views/Approval/components/SecurityEngine/actionSecurity';
import type { ParsedSigningState } from './actions/useParsedSigningAction';

const DEFAULT_RULE_MAP = new Map<string, RuleConfig>(
  defaultRules.map((rule) => [rule.id, rule])
);

const LEVEL_PRIORITY: Readonly<Record<Level, number>> = {
  [Level.FORBIDDEN]: 0,
  [Level.ERROR]: 1,
  [Level.DANGER]: 2,
  [Level.WARNING]: 3,
  [Level.SAFE]: 4,
};

const TRUE_DANGER_TX_RULE_IDS = new Set(['1016', '1019', '1020', '1021']);

export interface TerminalSecurityFinding {
  readonly key: string;
  readonly id: string;
  readonly level: Level;
  readonly description: string;
  readonly ignorable: boolean;
  readonly acknowledged: boolean;
  readonly relaxedBySafe: boolean;
}

export interface TerminalSecurityEngineState {
  readonly status: 'skipped' | 'loading' | 'ready' | 'error';
  readonly blocked: boolean;
  readonly hasForbidden: boolean;
  readonly securityLevel?: Level;
  readonly findings: readonly TerminalSecurityFinding[];
  readonly unacknowledgedIgnorableKeys: readonly string[];
  readonly acknowledge: (ruleKey: string) => void;
  readonly undoAcknowledge: (ruleKey: string) => void;
  readonly acknowledgeAll: () => void;
  readonly retry: () => void;
}

export function evaluateTerminalSecurityGroups({
  groups,
  acknowledgedKeys,
  mode,
  ruleMap = DEFAULT_RULE_MAP,
}: {
  readonly groups: readonly ActionSecurityGroup[];
  readonly acknowledgedKeys: readonly string[];
  readonly mode: 'transaction' | 'typedData' | 'text';
  readonly ruleMap?: ReadonlyMap<string, RuleConfig>;
}): {
  readonly blocked: boolean;
  readonly hasForbidden: boolean;
  readonly securityLevel?: Level;
  readonly findings: readonly TerminalSecurityFinding[];
  readonly unacknowledgedIgnorableKeys: readonly string[];
} {
  const acknowledgedSet = new Set(acknowledgedKeys);
  const gateMode = mode === 'transaction' ? 'transaction' : 'typedData';
  const findings: TerminalSecurityFinding[] = [];
  let hasForbidden = false;

  // Strip FORBIDDEN from acknowledged keys so FORBIDDEN is never ignorable.
  const ignorableAcknowledgedKeys: string[] = [];
  for (const group of groups) {
    const enabled = group.results.filter((item) => item.enable);
    const hasSafe = enabled.some((item) => item.level === Level.SAFE);

    for (const item of enabled) {
      if (item.level === Level.FORBIDDEN) {
        hasForbidden = true;
      }
      if (
        item.level !== Level.FORBIDDEN &&
        item.level !== Level.DANGER &&
        item.level !== Level.WARNING &&
        item.level !== Level.SAFE
      ) {
        continue;
      }
      const ruleKey = getSecurityRuleKey(item.id, group.scope);
      const isTrueDanger =
        mode === 'transaction' &&
        item.level === Level.DANGER &&
        TRUE_DANGER_TX_RULE_IDS.has(item.id);
      const relaxedBySafe =
        hasSafe &&
        (item.level === Level.DANGER || item.level === Level.WARNING) &&
        !isTrueDanger;
      const ignorable =
        (item.level === Level.DANGER || item.level === Level.WARNING) &&
        !relaxedBySafe;
      const acknowledged = ignorable && acknowledgedSet.has(ruleKey);
      if (acknowledged) {
        ignorableAcknowledgedKeys.push(ruleKey);
      }

      const config = ruleMap.get(item.id);
      const description =
        config?.descriptions?.[item.level] ||
        item.valueDescription ||
        config?.valueDescription ||
        item.id;

      findings.push({
        key: ruleKey,
        id: item.id,
        level: item.level,
        description,
        ignorable,
        acknowledged,
        relaxedBySafe,
      });
    }
  }

  findings.sort((a, b) => {
    const levelDiff = LEVEL_PRIORITY[a.level] - LEVEL_PRIORITY[b.level];
    if (levelDiff !== 0) return levelDiff;
    return a.id.localeCompare(b.id);
  });

  const gate = getActionSecurityGate(
    groups as ActionSecurityGroup[],
    ignorableAcknowledgedKeys,
    gateMode
  );
  const unacknowledgedIgnorableKeys = findings
    .filter((f) => f.ignorable && !f.acknowledged)
    .map((f) => f.key);
  const blocked = hasForbidden || gate.hasUnProcessSecurityResult;
  const securityLevel = hasForbidden ? Level.FORBIDDEN : gate.securityLevel;

  return {
    blocked,
    hasForbidden,
    securityLevel,
    findings,
    unacknowledgedIgnorableKeys,
  };
}

export function useTerminalSecurityEngine(
  request: TerminalSigningRequestView,
  parsed: ParsedSigningState,
  onRetryParse?: () => void
): TerminalSecurityEngineState {
  const wallet = useWallet();
  const [retryCounter, setRetryCounter] = useState(0);
  const [acknowledgedKeys, setAcknowledgedKeys] = useState<string[]>([]);
  const [ruleMap, setRuleMap] = useState<ReadonlyMap<string, RuleConfig>>(
    DEFAULT_RULE_MAP
  );
  const [evaluation, setEvaluation] = useState<{
    status: 'loading' | 'ready' | 'error';
    version: number;
    groups: ActionSecurityGroup[];
    mode: 'transaction' | 'typedData' | 'text';
  }>({
    status: 'loading',
    version: 0,
    groups: [],
    mode: 'transaction',
  });
  const evalSeqRef = useRef(0);

  const approvalId = request.activeApproval?.approvalId;
  const shouldEvaluate =
    request.executionMode === 'live' &&
    request.scope === 'external' &&
    request.status === 'awaitingApproval' &&
    request.activeApproval?.approvalComponent === 'TerminalReview' &&
    typeof wallet.executeSecurityEngine === 'function';

  // Reset per-approval acknowledgements strictly on request or approval boundary.
  useEffect(() => {
    setAcknowledgedKeys([]);
  }, [request.requestId, approvalId]);

  // Load live configured rule descriptions if available.
  useEffect(() => {
    if (
      !shouldEvaluate ||
      typeof wallet.getSecurityEngineRules !== 'function'
    ) {
      return;
    }
    let active = true;
    void wallet
      .getSecurityEngineRules()
      .then((rules) => {
        if (!active || !Array.isArray(rules) || rules.length === 0) return;
        const merged = new Map<string, RuleConfig>(DEFAULT_RULE_MAP);
        for (const rule of rules) {
          if (rule?.id) merged.set(rule.id, rule);
        }
        setRuleMap(merged);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [shouldEvaluate, wallet]);

  useEffect(() => {
    if (!shouldEvaluate) {
      return;
    }

    const version = ++evalSeqRef.current;
    const mode: 'transaction' | 'typedData' | 'text' =
      request.signingKind === 'eth_sendTransaction'
        ? 'transaction'
        : request.signingKind === 'personal_sign'
        ? 'text'
        : 'typedData';

    if (parsed.status === 'loading') {
      setEvaluation({ status: 'loading', version, groups: [], mode });
      return;
    }

    // Legacy eth_signTypedData_v1 has no Rabby Action rules in Popup either.
    if (request.signingKind === 'eth_signTypedData_v1') {
      setEvaluation({ status: 'ready', version, groups: [], mode });
      return;
    }

    const requestChain = findChainByID(request.chainId) || getEthChain();
    if (requestChain.isTestnet && request.signingKind !== 'personal_sign') {
      setEvaluation({ status: 'ready', version, groups: [], mode });
      return;
    }

    if (parsed.status === 'fallback') {
      setEvaluation({ status: 'error', version, groups: [], mode });
      return;
    }

    setEvaluation({ status: 'loading', version, groups: [], mode });
    let active = true;

    const run = async () => {
      const provider = {
        getTimeSpan,
        hasAddress:
          typeof wallet.hasAddress === 'function'
            ? wallet.hasAddress
            : async () => false,
      };
      const resultGroups: Result[][] = [];

      if (parsed.status === 'transaction') {
        const chain = findChainByID(parsed.chainId) || getEthChain();
        if (chain.isTestnet) {
          if (active && evalSeqRef.current === version) {
            setEvaluation({ status: 'ready', version, groups: [], mode });
          }
          return;
        }
        if (parsed.actions.length === 0) {
          throw new Error('Empty transaction action batch');
        }
        const results = await Promise.all(
          parsed.actions.map(async ({ data, requireData }) => {
            const ctx = await formatSecurityEngineContext({
              type: 'transaction',
              actionData: data,
              requireData,
              chainId: chain.serverId,
              isTestnet: false,
              provider,
            });
            return wallet.executeSecurityEngine(ctx);
          })
        );
        resultGroups.push(...results);
      } else if (parsed.status === 'typed_data') {
        const results = await Promise.all(
          parsed.actions.map(async ({ data, requireData }) => {
            const targetChainId = data.chainId
              ? Number(data.chainId)
              : parsed.chainId;
            const chain = findChainByID(targetChainId) || getEthChain();
            if (chain.isTestnet) return [];
            const ctx = await formatSecurityEngineContext({
              type: 'typed_data',
              actionData: data,
              requireData,
              chainId: chain.serverId,
              isTestnet: false,
              provider,
              origin: request.origin,
            });
            return wallet.executeSecurityEngine(ctx);
          })
        );
        resultGroups.push(...results);
      } else if (parsed.status === 'text') {
        const chain = findChainByID(parsed.chainId) || getEthChain();
        const ctx = await formatSecurityEngineContext({
          type: 'text',
          actionData: parsed.data || ({} as any),
          requireData: parsed.requireData,
          chainId: chain.serverId,
          isTestnet: false,
          provider,
          origin: request.origin,
        });
        const results = await wallet.executeSecurityEngine(ctx);
        resultGroups.push(results);
      }

      if (!active || evalSeqRef.current !== version) return;
      if (
        resultGroups.some((group) => !Array.isArray(group)) ||
        hasActionSecurityError(resultGroups)
      ) {
        setEvaluation({ status: 'error', version, groups: [], mode });
        return;
      }

      const scopePrefix = `${approvalId || 'unbound'}:${version}`;
      const groups: ActionSecurityGroup[] = resultGroups.map(
        (results, index) => ({
          scope: `${scopePrefix}:${index}`,
          results,
        })
      );
      setEvaluation({ status: 'ready', version, groups, mode });
    };

    void run().catch(() => {
      if (active && evalSeqRef.current === version) {
        setEvaluation({ status: 'error', version, groups: [], mode });
      }
    });

    return () => {
      active = false;
    };
  }, [
    shouldEvaluate,
    wallet,
    request.requestId,
    request.origin,
    request.chainId,
    request.signingKind,
    approvalId,
    parsed,
    retryCounter,
  ]);

  const evaluated = useMemo(() => {
    if (!shouldEvaluate || evaluation.status !== 'ready') {
      return null;
    }
    return evaluateTerminalSecurityGroups({
      groups: evaluation.groups,
      acknowledgedKeys,
      mode: evaluation.mode,
      ruleMap,
    });
  }, [shouldEvaluate, evaluation, acknowledgedKeys, ruleMap]);

  const acknowledge = useCallback((ruleKey: string) => {
    setAcknowledgedKeys((prev) =>
      prev.includes(ruleKey) ? prev : [...prev, ruleKey]
    );
  }, []);

  const undoAcknowledge = useCallback((ruleKey: string) => {
    setAcknowledgedKeys((prev) => prev.filter((item) => item !== ruleKey));
  }, []);

  const acknowledgeAll = useCallback(() => {
    if (!evaluated) return;
    const keys = evaluated.unacknowledgedIgnorableKeys;
    if (keys.length === 0) return;
    setAcknowledgedKeys((prev) => Array.from(new Set([...prev, ...keys])));
  }, [evaluated]);

  const retry = useCallback(() => {
    setAcknowledgedKeys([]);
    if (parsed.status === 'fallback') {
      onRetryParse?.();
    }
    setRetryCounter((n) => n + 1);
  }, [parsed.status, onRetryParse]);

  if (!shouldEvaluate) {
    return {
      status: 'skipped',
      blocked: false,
      hasForbidden: false,
      findings: [],
      unacknowledgedIgnorableKeys: [],
      acknowledge,
      undoAcknowledge,
      acknowledgeAll,
      retry,
    };
  }

  if (evaluation.status === 'loading') {
    return {
      status: 'loading',
      blocked: true,
      hasForbidden: false,
      findings: [],
      unacknowledgedIgnorableKeys: [],
      acknowledge,
      undoAcknowledge,
      acknowledgeAll,
      retry,
    };
  }

  if (evaluation.status === 'error' || !evaluated) {
    return {
      status: 'error',
      blocked: true,
      hasForbidden: false,
      findings: [],
      unacknowledgedIgnorableKeys: [],
      acknowledge,
      undoAcknowledge,
      acknowledgeAll,
      retry,
    };
  }

  return {
    status: 'ready',
    blocked: evaluated.blocked,
    hasForbidden: evaluated.hasForbidden,
    securityLevel: evaluated.securityLevel,
    findings: evaluated.findings,
    unacknowledgedIgnorableKeys: evaluated.unacknowledgedIgnorableKeys,
    acknowledge,
    undoAcknowledge,
    acknowledgeAll,
    retry,
  };
}
