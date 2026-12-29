import { ContractApprovalItem } from '@/utils/approval';

export function checkoutContractSpender(
  contractApproval: ContractApprovalItem['list'][number]
) {
  return 'spender' in contractApproval
    ? contractApproval.spender
    : 'spenders' in contractApproval
      ? contractApproval.spenders?.[0]
      : null;
}
