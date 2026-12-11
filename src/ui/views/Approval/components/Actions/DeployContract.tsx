import React from 'react';
import { useTranslation } from 'react-i18next';
import { Col, Row, Table } from './components/Table';
import { PayNativeTokenNotice } from './components/PayNativeTokenNotice';

const DeployContract = ({
  payNativeTokenAmount,
  nativeTokenSymbol,
  nativeTokenDecimals,
}: {
  payNativeTokenAmount: string | number;
  nativeTokenSymbol: string;
  nativeTokenDecimals: number;
}) => {
  const { t } = useTranslation();

  return (
    <div>
      <Table>
        <Col>
          <Row isTitle>{t('page.signTx.deployContract.descriptionTitle')}</Row>
          <Row wrap>{t('page.signTx.deployContract.description')}</Row>
        </Col>
        <PayNativeTokenNotice
          payNativeTokenAmount={payNativeTokenAmount}
          nativeTokenSymbol={nativeTokenSymbol}
          nativeTokenDecimals={nativeTokenDecimals}
        />
      </Table>
    </div>
  );
};

export default DeployContract;
