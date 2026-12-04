import { BasicSafeInfo } from '@rabby-wallet/gnosis-sdk';
import { SafeTransactionItem } from '@rabby-wallet/gnosis-sdk/dist/api';
import { Button, Skeleton, Tooltip, message } from 'antd';
import {
  ApproveAction,
  ParseTxResponse,
  RevokeTokenApproveAction,
  SendAction,
} from 'background/service/openapi';
import { Account } from 'background/service/preference';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { groupBy } from 'lodash';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useGnosisSafeInfo } from '@/ui/hooks/useGnosisSafeInfo';
import { useAccount } from '@/ui/store-hooks';
import { getTokenSymbol } from '@/ui/utils/token';
import { findChain, findChainByID } from '@/utils/chain';
import { LoadingOutlined } from '@ant-design/icons';
import { SafeTransactionDataPartial } from '@safe-global/types-kit';
import { useMemoizedFn, useRequest, useMount } from 'ahooks';
import { CHAINS_ENUM, INTERNAL_REQUEST_ORIGIN, KEYRING_CLASS } from 'consts';
import { intToHex, toChecksumAddress } from '@ethereumjs/util';
import { useHistory } from 'react-router-dom';
import { Virtuoso } from 'react-virtuoso';
import IconUser from 'ui/assets/address-management.svg';
import IconChecked from 'ui/assets/checked.svg';
import IconUnknown from 'ui/assets/icon-unknown.svg';
import IconInformation from 'ui/assets/information.svg';
import IconTagYou from 'ui/assets/tag-you.svg';
import IconUnCheck from 'ui/assets/uncheck.svg';
import { NameAndAddress } from 'ui/component';
import AccountSelectDrawer from 'ui/component/AccountSelectDrawer';
import { isSameAddress, timeago, useWallet } from 'ui/utils';
import { validateEOASign, validateETHSign } from 'ui/utils/gnosis';
import { splitNumberByStep } from 'ui/utils/number';
import { getProtocol } from '@rabby-wallet/rabby-action';
import { ReplacePopup } from './ReplacePopup';
import { numberToHex } from 'viem';
import { usePopupContainer } from '@/ui/hooks/usePopupContainer';
import { UI_TYPE } from '@/constant/ui';
import {
  GNOSIS_REPLACE_QUERY_KEY,
  serializeGnosisSendReplaceContext,
} from '@/ui/utils/gnosisReplace';
import {
  getActionTypeTextByType,
  isKnownActionType,
} from '@/ui/views/Approval/components/Actions/utils';

interface TransactionConfirmationsProps {
  confirmations: SafeTransactionItem['confirmations'];
  threshold: number;
  owners: string[];
}

export type ConfirmationProps = {
  owner: string;
  type: string;
  hash: string;
  signature: string | null;
};

const validateConfirmation = (
  txHash: string,
  signature: string,
  ownerAddress: string,
  type: string,
  version: string,
  safeAddress: string,
  tx: SafeTransactionDataPartial,
  networkId: number,
  owners: string[]
) => {
  if (!owners.find((owner) => isSameAddress(owner, ownerAddress))) return false;
  switch (type) {
    case 'EOA':
      try {
        return validateEOASign(
          signature,
          ownerAddress,
          tx,
          version,
          safeAddress,
          networkId
        );
      } catch (e) {
        return false;
      }
    case 'ETH_SIGN':
      try {
        return validateETHSign(signature, txHash, ownerAddress);
      } catch (e) {
        return false;
      }
    default:
      return false;
  }
};

const TransactionConfirmations = ({
  confirmations,
  threshold,
  owners,
}: TransactionConfirmationsProps) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const [visibleAccounts, setVisibleAccounts] = useState<Account[]>([]);
  const init = async () => {
    const accounts = await wallet.getAllVisibleAccountsArray();
    setVisibleAccounts(accounts);
  };
  useMount(() => {
    init();
  });
  return (
    <div className="tx-confirm">
      <div className="tx-confirm__head">
        {confirmations.length >= threshold ? (
          t('Enough signature collected')
        ) : (
          <>
            <span className="number">{threshold - confirmations.length}</span>{' '}
            more confirmation needed
          </>
        )}
      </div>
      <ul className="tx-confirm__list">
        {owners.map((owner) => (
          <li
            className={clsx({
              checked: confirmations.find((confirm) =>
                isSameAddress(confirm.owner, owner)
              ),
            })}
            key={owner}
          >
            <img
              src={
                confirmations.find((confirm) =>
                  isSameAddress(confirm.owner, owner)
                )
                  ? IconChecked
                  : IconUnCheck
              }
              className="icon icon-check"
            />
            <NameAndAddress
              address={owner}
              className="text-13"
              nameClass="max-129 text-13"
              addressClass="text-13 leading-[16px]"
              noNameClass="no-name"
            />
            {visibleAccounts.find((account) =>
              isSameAddress(account.address, owner)
            ) ? (
              <img src={IconTagYou} className="icon-tag" />
            ) : (
              <></>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

const TransactionExplain = ({
  explain,
  onView,
  isViewLoading,
  serverId,
}: {
  explain: ParseTxResponse;
  isViewLoading: boolean;
  onView(): void;
  serverId: string;
}) => {
  const { t } = useTranslation();
  let icon: React.ReactNode = (
    <img className="icon icon-explain" src={IconUnknown} />
  );
  let content: string | React.ReactNode = t('page.safeQueue.unknownTx');
  const wallet = useWallet();
  const { data: spenderProtocol } = useRequest(async () => {
    if (explain?.action?.data && 'spender' in explain.action.data) {
      const { desc } = await wallet.openapi.addrDesc(
        explain?.action?.data?.spender
      );
      return getProtocol(desc.protocol, serverId);
    }
  });

  const { data: contractProtocol } = useRequest(async () => {
    if (
      explain?.action?.data &&
      !('spender' in (explain?.action?.data || {})) &&
      explain?.contract_call?.contract?.id
    ) {
      const { desc } = await wallet.openapi.addrDesc(
        explain?.contract_call?.contract?.id
      );
      return getProtocol(desc.protocol, serverId);
    }
  });

  if (explain) {
    if (explain?.action?.type === 'revoke_token') {
      const data = explain.action.data as RevokeTokenApproveAction;
      icon = (
        <img
          src={spenderProtocol?.logo_url || IconUnknown}
          className="icon icon-explain"
        />
      );
      content = (
        <Trans
          i18nKey="page.safeQueue.cancelExplain"
          values={{
            token: getTokenSymbol(data.token),
            protocol:
              spenderProtocol?.name || t('page.safeQueue.unknownProtocol'),
          }}
        />
      );
    } else if (explain?.action?.type === 'approve_token') {
      const data = explain.action.data as ApproveAction;
      icon = (
        <img
          src={spenderProtocol?.logo_url || IconUnknown}
          className="icon icon-explain"
        />
      );
      content = (
        <Trans
          i18nKey="page.safeQueue.approvalExplain"
          values={{
            token: getTokenSymbol(data.token),
            count:
              data.token.amount < 1e9
                ? splitNumberByStep(data.token.amount)
                : t('page.safeQueue.unlimited'),
            protocol:
              spenderProtocol?.name || t('page.safeQueue.unknownProtocol'),
          }}
        />
      );
    } else if (explain?.action?.type === 'send_token') {
      const data = explain.action.data as SendAction;
      icon = <img className="icon icon-explain" src={IconUser} />;
      content = `${t('page.safeQueue.action.send')} ${splitNumberByStep(
        data.token.amount
      )} ${getTokenSymbol(data.token)}`;
    } else if (explain?.action?.type === 'cancel_tx') {
      content = t('page.safeQueue.action.cancel');
    } else if (
      explain?.action?.type !== 'contract_call' &&
      isKnownActionType(explain?.action?.type || '')
    ) {
      icon = contractProtocol?.logo_url ? (
        <img className="icon icon-explain" src={contractProtocol?.logo_url} />
      ) : null;
      content = getActionTypeTextByType(explain?.action?.type || '');
    } else if (explain?.contract_call) {
      icon = (
        <img
          src={contractProtocol?.logo_url || IconUnknown}
          className="icon icon-explain"
        />
      );
      content = explain.contract_call.func;
    }
  }

  return (
    <p className="tx-explain">
      {icon || <img className="icon icon-explain" src={IconUnknown} />}
      <span>{content || t('page.safeQueue.unknownTx')}</span>
      <Button
        type="primary"
        className="tx-explain__view"
        onClick={onView}
        loading={isViewLoading}
      >
        {t('page.safeQueue.viewBtn')}
      </Button>
    </p>
  );
};

const GnosisTransactionItem = ({
  data,
  networkId,
  safeInfo,
  onSubmit,
}: {
  data: SafeTransactionItem;
  networkId: string;
  safeInfo: BasicSafeInfo;
  onSubmit(data: SafeTransactionItem): void;
}) => {
  const wallet = useWallet();
  const { t } = useTranslation();
  const [explain, setExplain] = useState<ParseTxResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const submitAt = dayjs(data.submissionDate).valueOf();

  const [isShowReplacePopup, setIsShowReplacePopup] = useState(false);

  const now = dayjs().valueOf();
  const ago = timeago(now, submitAt);
  let agoText = '';

  if (ago.hour <= 0 && ago.minute <= 0) {
    ago.minute = 1;
  }
  if (ago.hour < 24) {
    if (ago.hour > 0) {
      agoText += `${ago.hour} ${t('hour')}`;
    }
    if (ago.minute > 0) {
      if (agoText) agoText += ' ';
      agoText += `${ago.minute} ${t('min')}`;
    }
    agoText += ` ${t('ago')}`;
  } else {
    const date = dayjs(data.submissionDate);
    agoText = date.format('YYYY/MM/DD');
  }

  const init = async () => {
    const chain = findChainByID(+networkId)!;
    const res = await wallet.openapi.parseTx({
      chainId: chain.serverId,
      tx: {
        chainId: Number(networkId),
        from: data.safe,
        to: data.to,
        data: data.data || '0x',
        value: `0x${Number(data.value).toString(16)}`,
        nonce: intToHex(Number(data.nonce)),
        gasPrice: '0x0',
        gas: '0x0',
      },
      origin: INTERNAL_REQUEST_ORIGIN,
      addr: data.safe,
    });
    setExplain(res);
  };

  const handleView = async () => {
    setIsLoading(true);
    const account = (await wallet.getCurrentAccount())!;
    const params = {
      chainId: Number(networkId),
      from: toChecksumAddress(data.safe),
      to: data.to,
      data: data.data || '0x',
      value: `0x${Number(data.value).toString(16)}`,
      nonce: intToHex(Number(data.nonce)),
      safeTxGas: data.safeTxGas,
      gasPrice: Number(data.gasPrice),
      baseGas: data.baseGas,
      operation: data.operation,
      safeTxHash: data.safeTxHash,
    };
    const tmpBuildAccount: Account = {
      address: safeInfo.owners[0],
      type: KEYRING_CLASS.WATCH,
      brandName: KEYRING_CLASS.WATCH,
    };
    await wallet.buildGnosisTransaction(
      account.address,
      tmpBuildAccount,
      params,
      safeInfo.version,
      networkId
    );
    await wallet.setGnosisTransactionHash(data.safeTxHash);
    await Promise.all(
      data.confirmations.map((confirm) => {
        return wallet.gnosisAddPureSignature(confirm.owner, confirm.signature);
      })
    );
    setIsLoading(false);
    wallet.sendRequest({
      method: 'eth_sendTransaction',
      params: [
        {
          ...params,
          isViewGnosisSafe: true,
        },
      ],
      $ctx: { safeTxHash: data.safeTxHash },
    });
    if (UI_TYPE.isPop) {
      window.close();
    }
  };

  const history = useHistory();
  const handleReplace = async (type: string) => {
    if (type === 'send') {
      const search = new URLSearchParams();
      search.set(
        GNOSIS_REPLACE_QUERY_KEY,
        serializeGnosisSendReplaceContext({
          safeAddress: data.safe,
          nonce: Number(data.nonce),
          chainId: Number(networkId),
        })
      );
      if (UI_TYPE.isDesktop) {
        search.set('action', 'send');
        history.replace(`/desktop/profile?${search.toString()}`);
      } else {
        history.replace({
          pathname: '/send-token',
          search: `?${search.toString()}`,
          state: {
            from: '/gnosis-queue',
          },
        });
      }
    } else if (type === 'reject') {
      const params = {
        chainId: Number(networkId),
        from: toChecksumAddress(data.safe),
        to: toChecksumAddress(data.safe),
        data: '0x',
        value: '0x0',
        nonce: intToHex(Number(data.nonce)),
        safeTxGas: 0,
        gasPrice: '0',
        baseGas: 0,
      };
      wallet.sendRequest({
        method: 'eth_sendTransaction',
        params: [params],
      });
      if (UI_TYPE.isPop) {
        window.close();
      }
    }
  };

  useMount(() => {
    init();
  });

  const { getContainer } = usePopupContainer();

  return (
    <>
      <div
        className={clsx('queue-item', {
          canExec:
            data.confirmations.length >= safeInfo.threshold &&
            +data.nonce === +safeInfo.nonce,
        })}
      >
        <div className="queue-item__time">
          <span>{agoText}</span>
          <span>
            {t('global.nonce')}: {data.nonce}
          </span>
        </div>
        <div className="queue-item__info">
          {explain ? (
            <TransactionExplain
              explain={explain}
              onView={handleView}
              serverId={findChainByID(+networkId)!.serverId}
              isViewLoading={isLoading}
            />
          ) : (
            <Skeleton.Button active style={{ width: 336, height: 25 }} />
          )}
        </div>
        <TransactionConfirmations
          confirmations={data.confirmations}
          threshold={safeInfo.threshold}
          owners={safeInfo.owners}
        />
        <div className="queue-item__footer">
          <Tooltip
            classNames={{ root: 'rectangle' }}
            title={
              +data.nonce !== +safeInfo.nonce ? (
                <Trans
                  i18nKey="page.safeQueue.LowerNonceError"
                  values={{ nonce: safeInfo.nonce }}
                />
              ) : null
            }
          >
            <div>
              <Button
                type="primary"
                size="large"
                className="submit-btn"
                onClick={() => onSubmit(data)}
                disabled={
                  data.confirmations.length < safeInfo.threshold ||
                  +data.nonce !== +safeInfo.nonce
                }
              >
                {t('page.safeQueue.submitBtn')}
              </Button>
            </div>
          </Tooltip>
          <Button
            type="primary"
            size="large"
            ghost
            className="replace-btn"
            onClick={() => setIsShowReplacePopup(true)}
          >
            {t('page.safeQueue.replaceBtn')}
          </Button>
        </div>
      </div>
      <ReplacePopup
        visible={isShowReplacePopup}
        onClose={() => setIsShowReplacePopup(false)}
        onSelect={handleReplace}
        getContainer={getContainer}
      />
    </>
  );
};

/**
 * @description chain is expected always useful
 * @param props
 * @returns
 */
export const GnosisTransactionQueueList = (props: {
  usefulChain: CHAINS_ENUM;
  pendingTxs?: SafeTransactionItem[];
  loading?: boolean;
}) => {
  const { usefulChain: chain, pendingTxs, loading } = props;
  const networkId =
    findChain({
      enum: chain,
    })?.network || '';
  const wallet = useWallet();
  // const [safeInfo, setSafeInfo] = useState<SafeInfo | null>(null);
  const { t } = useTranslation();
  const [transactionsGroup, setTransactionsGroup] = useState<
    Record<string, SafeTransactionItem[]>
  >({});
  const [submitDrawerVisible, setSubmitDrawerVisible] = useState(false);
  const [
    submitTransaction,
    setSubmitTransaction,
  ] = useState<SafeTransactionItem | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadFaild, setIsLoadFaild] = useState(false);
  const [account] = useAccount();
  const history = useHistory();

  const { data: safeInfo, loading: isSafeInfoLoading } = useGnosisSafeInfo({
    address: account?.address,
    networkId,
  });

  const init = async (txs: SafeTransactionItem[], info: BasicSafeInfo) => {
    try {
      const account = (await wallet.syncGetCurrentAccount())!;

      const txHashValidation = await Promise.all(
        txs.map(async (safeTx) => {
          const tx: SafeTransactionDataPartial = {
            data: safeTx.data || '0x',
            gasPrice: safeTx.gasPrice || '0',
            gasToken: safeTx.gasToken,
            refundReceiver: safeTx.refundReceiver,
            to: safeTx.to,
            value: numberToHex(BigInt(safeTx.value)),
            safeTxGas: safeTx.safeTxGas.toString(),
            nonce: safeTx.nonce,
            operation: safeTx.operation,
            baseGas: safeTx.baseGas.toString(),
          };
          return wallet.validateGnosisTransaction(
            {
              account: account,
              tx,
              version: info.version,
              networkId,
            },
            safeTx.safeTxHash
          );
        })
      );

      setIsLoading(false);

      const transactions = txs
        .filter((safeTx, index) => {
          if (!txHashValidation[index]) return false;
          const tx: SafeTransactionDataPartial = {
            data: safeTx.data || '0x',
            gasPrice: safeTx.gasPrice || '0',
            gasToken: safeTx.gasToken,
            refundReceiver: safeTx.refundReceiver,
            to: safeTx.to,
            value: numberToHex(BigInt(safeTx.value)),
            safeTxGas: safeTx.safeTxGas.toString(),
            nonce: safeTx.nonce,
            operation: safeTx.operation,
            baseGas: safeTx.baseGas.toString(),
          };

          return safeTx.confirmations.every((confirm) =>
            validateConfirmation(
              safeTx.safeTxHash,
              confirm.signature,
              confirm.owner,
              confirm.signatureType,
              info.version,
              info.address,
              tx,
              Number(networkId),
              info.owners
            )
          );
        })
        .sort((a, b) => {
          return dayjs(a.submissionDate).isAfter(dayjs(b.submissionDate))
            ? -1
            : 1;
        });
      setTransactionsGroup(groupBy(transactions, 'nonce'));
    } catch (e) {
      console.error(e);
      setIsLoading(false);
      setIsLoadFaild(true);
    }
  };

  const handleSubmit = async (transaction: SafeTransactionItem) => {
    setSubmitTransaction(transaction);
    setSubmitDrawerVisible(true);
  };

  const handleConfirm = async (account: Account) => {
    if (!safeInfo) {
      return;
    }
    const currentAccount = (await wallet.getCurrentAccount())!;
    const data = submitTransaction;
    if (!data) return;
    try {
      setIsSubmitting(true);
      const params = {
        from: toChecksumAddress(data.safe),
        to: data.to,
        data: data.data || '0x',
        value: numberToHex(BigInt(data.value)),
        nonce: intToHex(Number(data.nonce)),
        safeTxGas: data.safeTxGas,
        gasPrice: Number(data.gasPrice),
        baseGas: data.baseGas,
        operation: data.operation,
      };
      await wallet.buildGnosisTransaction(
        currentAccount.address,
        account,
        params,
        safeInfo?.version,
        networkId
      );
      await Promise.all(
        data.confirmations.map((confirm) => {
          return wallet.gnosisAddPureSignature(
            confirm.owner,
            confirm.signature
          );
        })
      );
      await wallet.execGnosisTransaction(account);
      setIsSubmitting(false);
      if (UI_TYPE.isDesktop) {
        history.replace(
          history.location.pathname.startsWith('/desktop/profile')
            ? history.location.pathname
            : '/desktop/profile'
        );
      } else {
        window.close();
      }
    } catch (e) {
      message.error(e.message || JSON.stringify(e));
      setIsSubmitting(false);
    }
  };

  const handleCancel = () => {
    setSubmitDrawerVisible(false);
    setSubmitTransaction(null);
  };

  useEffect(() => {
    if (pendingTxs && safeInfo) {
      init(pendingTxs || [], safeInfo);
    }
  }, [pendingTxs, safeInfo]);

  const list = useMemo(() => {
    return Object.entries(transactionsGroup);
  }, [transactionsGroup]);

  const { getContainer } = usePopupContainer();

  return (
    <div className="queue-list h-full">
      {safeInfo && list.length ? (
        <Virtuoso
          style={{
            height: '100%',
          }}
          data={list}
          itemContent={(_, [nonce, items]) => {
            return items.length > 1 ? (
              <div className="pb-[20px]">
                <div className="queue-group">
                  <div className="queue-group__header">
                    <img
                      src={IconInformation}
                      className="icon icon-information"
                    />
                    <span>{t('page.safeQueue.sameNonceWarning')}</span>
                  </div>
                  {items.map((transaction) => (
                    <GnosisTransactionItem
                      data={transaction}
                      networkId={networkId}
                      safeInfo={safeInfo}
                      key={transaction.safeTxHash}
                      onSubmit={handleSubmit}
                    />
                  ))}
                </div>
              </div>
            ) : (
              items.map((transaction) => (
                <div key={transaction.safeTxHash} className="pb-[20px]">
                  <GnosisTransactionItem
                    data={transaction}
                    networkId={networkId}
                    safeInfo={safeInfo}
                    onSubmit={handleSubmit}
                  />
                </div>
              ))
            );
          }}
        ></Virtuoso>
      ) : (
        <div className="tx-history__empty">
          {isLoading || loading || isSafeInfoLoading ? (
            <>
              <LoadingOutlined className="text-24 text-r-neutral-foot" />
              <p className="text-14 text-r-neutral-foot mt-12">
                {t('page.safeQueue.loading')}
              </p>
            </>
          ) : isLoadFaild ? (
            <>
              <img
                className="load-faild"
                src="./images/gnosis-load-faild.png"
              />
              <p className="load-faild-desc">
                {t('page.safeQueue.loadingFaild')}
              </p>
            </>
          ) : (
            <>
              <img className="no-data" src="./images/nodata-tx.png" />
              <p className="text-14 text-r-neutral-foot mt-8">
                {t('page.safeQueue.noData')}
              </p>
            </>
          )}
        </div>
      )}

      <AccountSelectDrawer
        visible={submitDrawerVisible}
        onChange={handleConfirm}
        title={t('page.safeQueue.accountSelectTitle')}
        onCancel={handleCancel}
        isLoading={isSubmitting}
        networkId={networkId}
        owners={safeInfo?.owners}
        getContainer={getContainer}
      />
    </div>
  );
};
