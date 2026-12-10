export const SIGN_TX_APPROVAL_COMPONENT = 'SignTx';

type ApprovalLike = {
  id: string;
  data: { approvalComponent: string };
};

/**
 * Whether `approval` is still this page's SignTx request. Every SignTx path
 * that resolves, signs, sends or records the request checks this right before
 * acting, so a request replaced while the page was busy is never acted on.
 */
export const isActiveSignTxApproval = <T extends ApprovalLike>(
  approval: T | null | undefined,
  approvalId: string | undefined
): approval is T =>
  !!approval &&
  approval.id === approvalId &&
  approval.data.approvalComponent === SIGN_TX_APPROVAL_COMPONENT;
