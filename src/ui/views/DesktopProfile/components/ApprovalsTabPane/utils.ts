import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import updateLocale from 'dayjs/plugin/updateLocale';

dayjs.extend(relativeTime);
dayjs.extend(updateLocale);

import {
  ApprovalItem,
  AssetApprovalSpender,
  ContractApprovalItem,
  RiskNumMap,
  compareContractApprovalItemByRiskLevel,
} from '@/utils/approval';
import { ApprovalSpenderItemToBeRevoked } from '@/utils/approve';
import { SorterResult } from 'antd/es/table/interface';
import { obj2query, query2obj } from '@/ui/utils/url';
import { toRevokeItem } from '@/ui/utils/approvals/approvalItem';

export function formatTimeFromNow(time?: Date | number) {
  if (!time) return '';

  const obj = dayjs(time);
  if (!obj.isValid()) return '';

  dayjs.updateLocale('en', {
    relativeTime: {
      future: 'in %s',
      past: '%s ago',
      s: 'a few seconds',
      m: '1 minute',
      mm: '%d minutes',
      h: '1 hour',
      hh: '%d hours',
      d: '1 day',
      dd: '%d days',
      M: '1 month',
      MM: '%d months',
      y: '1 year',
      yy: '%d years',
    },
  });

  return dayjs(time).fromNow();
}

export function isRiskyContract(contract: ContractApprovalItem) {
  return ['danger', 'warning'].includes(contract.risk_level);
}

export function checkCompareContractItem(
  a: ContractApprovalItem,
  b: ContractApprovalItem,
  sortedInfo: SorterResult<ContractApprovalItem>,
  columnKey: string
) {
  const comparison = compareContractApprovalItemByRiskLevel(a, b);

  const isColumnAsc =
    sortedInfo.columnKey === columnKey && sortedInfo.order === 'ascend';

  return {
    comparison,
    shouldEarlyReturn: !!comparison,
    keepRiskFirstReturnValue: isColumnAsc ? -comparison : comparison,
  };
}

export function encodeRevokeItemIndex(approval: ApprovalItem) {
  return `${approval.chain}:${approval.id}`;
}

export function isSameRevokeItem(
  src: ApprovalSpenderItemToBeRevoked,
  target: ApprovalSpenderItemToBeRevoked
) {
  const base =
    src.approvalType === target.approvalType &&
    src.contractId === target.contractId &&
    src.spender === target.spender &&
    src.permit2Id === target.permit2Id &&
    src.spender === target.spender;

  if (!base) return false;

  if ('id' in src && 'id' in target) {
    return src.id === target.id && src.tokenId === target.tokenId;
  } else if ('nftTokenId' in src && 'nftTokenId' in target) {
    return (
      src.contractId === target.contractId &&
      src.isApprovedForAll === target.isApprovedForAll &&
      src.tokenId === target.tokenId &&
      src.abi === target.abi &&
      src.nftTokenId === target.nftTokenId &&
      src.nftContractName === target.nftContractName
    );
  }
}

const revokeItemKeys = new WeakMap<ApprovalSpenderItemToBeRevoked, string>();

export function encodeRevokeItem(item: ApprovalSpenderItemToBeRevoked) {
  let key = revokeItemKeys.get(item);
  if (key === undefined) {
    key = `revoke-item://?${obj2query(item as any)}`;
    revokeItemKeys.set(item, key);
  }
  return key;
}

const contractSpenderKeys = new WeakMap<object, string>();
const assetSpenderKeys = new WeakMap<object, string>();

function contractSpenderRevokeKey(
  contract: ContractApprovalItem,
  spenderHost: ContractApprovalItem['list'][number]
) {
  let key = contractSpenderKeys.get(spenderHost);
  if (key === undefined) {
    key = encodeRevokeItem(toRevokeItem(contract, spenderHost, true));
    contractSpenderKeys.set(spenderHost, key);
  }
  return key;
}

function assetSpenderRevokeKey(spender: AssetApprovalSpender) {
  let key = assetSpenderKeys.get(spender);
  if (key === undefined) {
    key = encodeRevokeItem(
      toRevokeItem(spender.$assetContract!, spender.$assetToken!, spender)
    );
    assetSpenderKeys.set(spender, key);
  }
  return key;
}

export function decodeRevokeItem(key: string) {
  const [, query] = key.split('?');
  const obj = (query2obj(query) as any) as ApprovalSpenderItemToBeRevoked;

  for (const objKey in obj) {
    if (obj[objKey] === 'null') {
      obj[objKey] = null;
    } else if (obj[objKey] === 'undefined') {
      obj[objKey] = undefined;
    } else if (obj[objKey] === 'true') {
      obj[objKey] = true;
    } else if (obj[objKey] === 'false') {
      obj[objKey] = false;
    }
  }

  return obj;
}

export function getFinalRiskInfo(contract: ContractApprovalItem) {
  const eva = contract.$contractRiskEvaluation;
  const finalMaxScore = Math.max(eva.clientMaxRiskScore, eva.serverRiskScore);

  const isDanger = finalMaxScore >= RiskNumMap.danger;
  const isWarning = !isDanger && finalMaxScore >= RiskNumMap.warning;

  return {
    isServerRisk: eva.serverRiskScore >= RiskNumMap.warning,
    // isServerDanger: eva.serverRiskScore >= RiskNumMap.danger,
    // isServerWarning: eva.serverRiskScore >= RiskNumMap.warning,
    isDanger,
    isWarning,
  };
}

export function dedupeSelectedRows(
  selectedRows?: ApprovalSpenderItemToBeRevoked[]
) {
  const selectedRowsSet = new Set<string>();

  return (selectedRows || []).filter((row) => {
    const key = encodeRevokeItem(row);
    if (selectedRowsSet.has(key)) return false;

    selectedRowsSet.add(key);
    return true;
  });
}

export type TableSelectResult = {
  isSelectedAll: boolean;
  isIndeterminate: boolean;
};
export function isSelectedAllContract(
  contractApprovals: ContractApprovalItem[],
  selectedRows: ApprovalSpenderItemToBeRevoked[]
) {
  const set = new Set<string>(selectedRows.map((x) => encodeRevokeItem(x)));
  const result: TableSelectResult = {
    isSelectedAll: false,
    isIndeterminate: false,
  };

  const hasSelected = selectedRows.length > 0;

  for (const contractApproval of contractApprovals) {
    const selectedSpenderHosts = contractApproval.list.filter((spenderHost) =>
      set.has(contractSpenderRevokeKey(contractApproval, spenderHost))
    );

    const isIndeterminate =
      selectedSpenderHosts.length > 0 &&
      selectedSpenderHosts.length < contractApproval.list.length;

    const noSelectAll = isIndeterminate || selectedSpenderHosts.length === 0;

    if (noSelectAll) {
      result.isIndeterminate = hasSelected;
      result.isSelectedAll = false;
    } else {
      result.isSelectedAll = true;
    }
  }

  return result;
}

export function isSelectedAllAssetApprovals(
  spenders: AssetApprovalSpender[],
  selectedRows: ApprovalSpenderItemToBeRevoked[]
) {
  const set = new Set<string>(selectedRows.map((x) => encodeRevokeItem(x)));
  const result: TableSelectResult = {
    isSelectedAll: false,
    isIndeterminate: false,
  };

  const hasSelected = set.size > 0;

  for (const spender of spenders) {
    if (!set.has(assetSpenderRevokeKey(spender))) {
      result.isIndeterminate = hasSelected;
      result.isSelectedAll = false;
    } else {
      result.isSelectedAll = true;
    }
  }

  return result;
}
