import { ParsedTransactionActionData } from '@rabby-wallet/rabby-action';
import BigNumber from 'bignumber.js';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatTokenAmount } from 'ui/utils/number';
import { Col, Row } from './Table';

export const NATIVE_VALUE_UNEXPECTED_ACTIONS = [
  'approveToken',
  'revokeToken',
  'approveNFT',
  'revokeNFT',
  'approveNFTCollection',
  'revokeNFTCollection',
  'revokePermit2',
  'permit2BatchRevokeToken',
  'sendNFT',
  'unWrapToken',
  'transferOwner',
  'cancelTx',
] as const;

export const isNativeValueUnexpectedAction = (
  action: ParsedTransactionActionData
) => NATIVE_VALUE_UNEXPECTED_ACTIONS.some((key) => action[key]);

export const parseNativeTokenAmount = (
  value: string | number,
  decimals: number
) => {
  try {
    const rawValue = BigInt(value);
    if (rawValue <= 0n) return null;
    return new BigNumber(rawValue.toString()).div(
      new BigNumber(10).pow(decimals)
    );
  } catch {
    return null;
  }
};

export const PayNativeTokenNotice = ({
  payNativeTokenAmount,
  nativeTokenSymbol,
  nativeTokenDecimals,
}: {
  payNativeTokenAmount: string | number;
  nativeTokenSymbol: string;
  nativeTokenDecimals: number;
}) => {
  const { t } = useTranslation();
  const amount = parseNativeTokenAmount(
    payNativeTokenAmount,
    nativeTokenDecimals
  );

  if (!amount) return null;

  return (
    <Col>
      <Row isTitle>
        {t('page.signTx.contractCall.payNativeToken', {
          symbol: nativeTokenSymbol,
        })}
      </Row>
      <Row>
        {formatTokenAmount(amount.toFixed())} {nativeTokenSymbol}
      </Row>
    </Col>
  );
};
