export const isApprovalProcessDisabled = ({
  securityBlocked,
  hasUnprocessedSecurityResult,
  payGasByGasAccount,
  gasAccountCanPay,
  useGasLess,
  disabledProcess,
  bunkerSealed = false,
}: {
  securityBlocked: boolean;
  hasUnprocessedSecurityResult: boolean;
  payGasByGasAccount: boolean;
  gasAccountCanPay?: boolean;
  useGasLess: boolean;
  disabledProcess: boolean;
  bunkerSealed?: boolean;
}) => {
  // A sealed address cannot sign, whoever pays the gas.
  if (bunkerSealed) return true;
  // An alternate gas payment method can only clear a gas-related block.
  if (securityBlocked || hasUnprocessedSecurityResult) return true;
  if (payGasByGasAccount) return !gasAccountCanPay;
  return useGasLess ? false : disabledProcess;
};
