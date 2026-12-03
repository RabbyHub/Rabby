import { Result } from '@rabby-wallet/rabby-security-engine';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import ViewRawModal from '../TxComponents/ViewRawModal';
import {
  ApproveTokenRequireData,
  ContractRequireData,
  MultiSigRequireData,
  SwapTokenOrderRequireData,
  BatchApproveTokenRequireData,
  ActionRequireData,
  ParsedTypedDataActionData,
  ParsedTransactionActionData,
} from '@rabby-wallet/rabby-action';
import { getActionTypeText } from './utils';
import { ReactComponent as RcIconArrowRight } from 'ui/assets/approval/edit-arrow-right.svg';
import BuyNFT from './BuyNFT';
import SellNFT from './SellNFT';
import Permit from './Permit';
import Permit2 from './Permit2';
import ContractCall from './ContractCall';
import SwapTokenOrder from './SwapTokenOrder';
import SignMultisig from './SignMultisig';
import CreateKey from '../TextActions/CreateKey';
import VerifyAddress from '../TextActions/VerifyAddress';
import BatchSellNFT from './BatchSellNFT';
import BatchPermit2 from './BatchPermit2';
import { TooltipWithMagnetArrow } from '@/ui/component/Tooltip/TooltipWithMagnetArrow';
import { ReactComponent as IconQuestionMark } from 'ui/assets/sign/question-mark.svg';
import clsx from 'clsx';
import { NoActionAlert } from '../NoActionAlert/NoActionAlert';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import CoboSafeCreate from './CoboSafeCreate';
import CoboSafeModificationRule from './CoboSafeModificationRole';
import CoboSafeModificationDelegatedAddress from './CoboSafeModificationDelegatedAddress';
import CoboSafeModificationTokenApproval from './CoboSafeModificationTokenApproval';
import { CommonAction } from '../CommonAction';
import { ActionWrapper } from '../ActionWrapper';
import { Chain } from '@/types/chain';
import { OriginInfo } from '../OriginInfo';
import { Card } from '../Card';
import { MessageWrapper, SignMessageContent } from '../TextActions';
import { Divide } from '../Divide';
import { Col, Row } from '../Actions/components/Table';
import LogoWithText from '../Actions/components/LogoWithText';
import { TransactionActionList } from '../Actions/components/TransactionActionList';
import { noop } from '@/ui/utils';
import { BalanceChangeWrapper } from '../TxComponents/BalanceChangeWrapper';
import { ParseCommonResponse } from '@rabby-wallet/rabby-api/dist/types';
import { Account } from '@/background/service/preference';
import { Copy } from 'ui/component';
import { SignMessageHighlightToken } from '../signMessageHighlighter';
import { SignMessageAddressDataMap } from '../signMessageAddressData';
import { SecurityEngineScopeProvider } from '@/ui/state/securityEngine';
import { getEthChain } from '@/utils/chain';

export interface MultiActionProps {
  actionList: ParsedTypedDataActionData[] | ParsedTransactionActionData[];
  requireDataList: ActionRequireData[];
  engineResultList: Result[][];
  securityScopes?: string[];
}

const ActionItem = ({
  raw,
  chain,
  data,
  requireData,
  engineResults,
  account,
  message,
  origin,
}: {
  data: ParsedTypedDataActionData | null;
  requireData: ActionRequireData;
  chain?: Chain;
  engineResults: Result[];
  raw: Record<string, any>;
  message: string;
  typedDataActionData?: ParseCommonResponse | null;
  account: Account;
  origin: string;
}) => {
  const { t } = useTranslation();

  const isUnknown = (!data?.actionType && !data?.common) || data?.contractCall;

  const actionName = useMemo(() => {
    return getActionTypeText(data);
  }, [data]);

  const handleViewRawClick = () => {
    ViewRawModal.open({
      raw,
    });
  };

  return (
    <Card>
      <div
        className={clsx('action-header', {
          'is-unknown': isUnknown,
        })}
      >
        <div className="left">
          <span>{actionName}</span>
          {isUnknown && (
            <TooltipWithMagnetArrow
              inApproval
              placement="bottom"
              overlayClassName="rectangle w-[max-content] decode-tooltip"
              title={
                <NoActionAlert
                  account={account}
                  data={{
                    origin,
                    text: message,
                  }}
                />
              }
            >
              <IconQuestionMark className="w-14 text-r-neutral-foot ml-2 mt-2" />
            </TooltipWithMagnetArrow>
          )}
        </div>
        <div className="right">
          <div
            className="float-right text-13 cursor-pointer flex items-center view-raw"
            onClick={handleViewRawClick}
          >
            {t('page.signTx.viewRaw')}
            <ThemeIcon
              className="icon icon-arrow-right"
              src={RcIconArrowRight}
            />
          </div>
        </div>
      </div>

      {data && <Divide />}

      {raw.primaryType && chain?.isTestnet && (
        <div className="container border-b border-rabby-neutral-line">
          <Col>
            <Row isTitle>{t('page.signTx.primaryType')}</Row>
            <Row wrap>
              <div className="relative flex items-center">
                <span className="break-all" title={raw.primaryType}>
                  {raw.primaryType}
                </span>
              </div>
            </Row>
          </Col>
        </div>
      )}

      <div className="container">
        {!chain?.isTestnet && (
          <>
            {(data?.actionType || data?.actionType === null) && (
              <>
                {chain && (
                  <Col>
                    <Row isTitle>{t('page.signTx.chain')}</Row>
                    <Row>
                      <LogoWithText
                        logo={chain.logo}
                        text={chain.name}
                        logoRadius="100%"
                      />
                    </Row>
                  </Col>
                )}

                {data.permit && (
                  <Permit
                    data={data.permit}
                    requireData={requireData as ApproveTokenRequireData}
                    chain={chain}
                    engineResults={engineResults}
                  />
                )}
                {data.permit2 && chain && (
                  <Permit2
                    data={data.permit2}
                    requireData={requireData as ApproveTokenRequireData}
                    chain={chain}
                    engineResults={engineResults}
                  />
                )}
                {data.batchPermit2 && chain && (
                  <BatchPermit2
                    data={data.batchPermit2}
                    requireData={requireData as BatchApproveTokenRequireData}
                    chain={chain}
                    engineResults={engineResults}
                  />
                )}
                {data.swapTokenOrder && chain && (
                  <SwapTokenOrder
                    data={data.swapTokenOrder}
                    requireData={requireData as SwapTokenOrderRequireData}
                    chain={chain}
                    engineResults={engineResults}
                  />
                )}
                {data.buyNFT && chain && (
                  <BuyNFT
                    data={data.buyNFT}
                    requireData={requireData as ContractRequireData}
                    chain={chain}
                    engineResults={engineResults}
                    sender={data.sender}
                  />
                )}
                {data.batchSellNFT && chain && (
                  <BatchSellNFT
                    data={data.batchSellNFT}
                    requireData={requireData as ContractRequireData}
                    chain={chain}
                    engineResults={engineResults}
                    sender={data.sender}
                  />
                )}
                {data.sellNFT && chain && (
                  <SellNFT
                    data={data.sellNFT}
                    requireData={requireData as ContractRequireData}
                    chain={chain}
                    engineResults={engineResults}
                    sender={data.sender}
                  />
                )}
                {data.signMultiSig && (
                  <SignMultisig
                    data={data.signMultiSig}
                    requireData={requireData as MultiSigRequireData}
                    chain={chain}
                    engineResults={engineResults}
                  />
                )}
                {data.createKey && (
                  <CreateKey
                    data={data.createKey}
                    engineResults={engineResults}
                  />
                )}
                {data.verifyAddress && (
                  <VerifyAddress
                    data={data.verifyAddress}
                    engineResults={engineResults}
                  />
                )}
                {data.contractCall && chain && (
                  <ContractCall
                    data={data.permit}
                    requireData={requireData as ContractRequireData}
                    chain={chain}
                    engineResults={engineResults}
                    raw={raw}
                  />
                )}
                {data.coboSafeCreate && (
                  <CoboSafeCreate data={data.coboSafeCreate} />
                )}
                {data.coboSafeModificationRole && (
                  <CoboSafeModificationRule
                    data={data.coboSafeModificationRole}
                  />
                )}
                {data.coboSafeModificationDelegatedAddress && (
                  <CoboSafeModificationDelegatedAddress
                    data={data.coboSafeModificationDelegatedAddress}
                  />
                )}
                {data.coboSafeModificationTokenApproval && (
                  <CoboSafeModificationTokenApproval
                    data={data.coboSafeModificationTokenApproval}
                  />
                )}
                {data.common && (
                  <CommonAction
                    data={data.common}
                    requireData={requireData as ContractRequireData}
                    chain={chain}
                    engineResults={engineResults}
                  />
                )}
                {chain && (
                  <TransactionActionList
                    data={data}
                    requireData={requireData}
                    chain={chain}
                    engineResults={engineResults}
                    raw={raw}
                    isTypedData
                    onChange={noop}
                  />
                )}
              </>
            )}
          </>
        )}
      </div>

      {chain?.isTestnet && (
        <>
          <div className="p-[15px] whitespace-pre-wrap break-all overflow-y-auto text-[13px] leading-[16px] text-r-neutral-body h-[260px] font-medium">
            {JSON.stringify(raw, null, 2)}
          </div>
        </>
      )}
    </Card>
  );
};

const Actions = ({
  data,
  requireData,
  chain = getEthChain(),
  engineResults,
  raw,
  copyMessage,
  message,
  origin,
  originLogo,
  typedDataActionData,
  account,
  multiAction,
  messageTokens,
  addressData,
}: {
  data: ParsedTypedDataActionData | null;
  requireData: ActionRequireData;
  chain?: Chain;
  engineResults: Result[];
  raw: Record<string, any>;
  copyMessage: string;
  message: string;
  origin: string;
  originLogo?: string;
  typedDataActionData?: ParseCommonResponse | null;
  account: Account;
  multiAction?: MultiActionProps;
  messageTokens?: SignMessageHighlightToken[];
  addressData?: SignMessageAddressDataMap;
}) => {
  const { t } = useTranslation();

  const isMultiAction = useMemo(() => {
    return !!multiAction;
  }, [multiAction]);

  return (
    <>
      <ActionWrapper>
        <Card>
          <OriginInfo
            chain={chain}
            origin={origin}
            originLogo={originLogo}
            engineResults={engineResults}
          />
          <BalanceChangeWrapper
            data={data}
            balanceChange={typedDataActionData?.pre_exec_result?.balance_change}
            preExecSuccess={typedDataActionData?.pre_exec?.success}
            preExecVersion={
              typedDataActionData?.pre_exec_result?.pre_exec_version
            }
          />
        </Card>
        {isMultiAction && multiAction ? (
          (multiAction.actionList as ParsedTypedDataActionData[]).map(
            (action, index) => (
              <SecurityEngineScopeProvider
                key={index}
                scope={multiAction.securityScopes?.[index]}
              >
                <ActionItem
                  data={action}
                  requireData={multiAction.requireDataList[index]}
                  chain={chain}
                  engineResults={multiAction.engineResultList[index] || []}
                  raw={raw}
                  message={message}
                  account={account}
                  origin={origin}
                />
              </SecurityEngineScopeProvider>
            )
          )
        ) : (
          <ActionItem
            data={data}
            requireData={requireData}
            chain={chain}
            engineResults={engineResults}
            raw={raw}
            message={message}
            account={account}
            origin={origin}
          />
        )}
      </ActionWrapper>

      <Card className="mt-12">
        <MessageWrapper
          className={clsx({
            'no-action': !data,
          })}
        >
          <div className="title">
            <span className="title-text flex items-center gap-4">
              {t('page.signTx.typedDataMessage')}
              <Copy data={copyMessage} className="w-14 h-14" />
            </span>
          </div>
          <SignMessageContent
            text={message}
            tokens={messageTokens}
            chain={chain}
            addressData={addressData}
          />
        </MessageWrapper>
      </Card>
    </>
  );
};

export default Actions;
