import { useMemo, useState } from 'react';
import {
  RiskType,
  sortRisksDesc,
  useAddressRisks,
} from '@/ui/hooks/useAddressRisk';

export function useSendTokenRisks({
  fromAddress,
  accountType,
  toAddress,
  chainId,
  tokenId,
  hasPositiveTips,
  tokenRisk,
}: {
  fromAddress?: string;
  accountType?: string;
  toAddress: string;
  chainId?: string;
  tokenId?: string;
  hasPositiveTips: boolean;
  tokenRisk?: string;
}) {
  const { loading, risks, spoofingCheckFailed } = useAddressRisks({
    scene: 'send-token',
    fromAddress,
    toAddress,
    forbiddenCheck: {
      user_addr: fromAddress || '',
      to_addr: toAddress,
      chain_id: chainId,
      id: tokenId,
    },
  });

  const [addressRisk] = risks
    .filter((risk) => !hasPositiveTips || risk.type !== RiskType.NEVER_SEND)
    .sort(sortRisksDesc);
  const type = addressRisk?.type;
  const value = addressRisk?.value ?? tokenRisk;

  // Consent applies only to the warning the user saw for this transfer.
  // A late scam result must not inherit a checked first-transfer warning.
  const warning = useMemo(
    () =>
      value
        ? { fromAddress, accountType, toAddress, chainId, tokenId, type, value }
        : null,
    [fromAddress, accountType, toAddress, chainId, tokenId, type, value]
  );
  const [acknowledged, setAcknowledged] = useState<typeof warning>(null);
  const checked = !!warning && acknowledged === warning;

  return {
    mostImportantRisks: warning ? [warning] : [],
    checked,
    setChecked: (next: boolean) => setAcknowledged(next ? warning : null),
    canSubmit: !loading && (!warning || checked),
    spoofingCheckFailed,
  };
}
