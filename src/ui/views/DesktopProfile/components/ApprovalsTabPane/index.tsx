/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, {
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
} from 'react';
import { Alert, Tooltip } from 'antd';
import type { ColumnType, TableProps } from 'antd/es/table';
import { InfoCircleOutlined } from '@ant-design/icons';

import { formatUsdValue, isSameAddress, useWallet } from 'ui/utils';
import './style.css';

import { Chain, CHAINS_ENUM } from '@/types/chain';
import { getEIP7702RevokeSupportedChains } from '@/constant/eip7702';
import { findChainByEnum, findChainByServerID } from '@/utils/chain';

import {
  HandleClickTableRow,
  IVirtualTableCellPayload,
  VirtualTable,
} from './components/Table';
import PillsSwitch from '@/ui/component/PillsSwitch';

import IconSearch from 'ui/assets/search.svg';
import IconUnknown from 'ui/assets/icon-unknown-1.svg';

import { ReactComponent as RcIconQuestionCC } from './icons/question-cc.svg';
import { ReactComponent as RcIconRowArrowRightCC } from './icons/row-arrow-right-cc.svg';
import { ReactComponent as RcIconExternal } from './icons/icon-share-cc.svg';
import { ReactComponent as RcIconEmpty } from '@/ui/assets/dashboard/asset-empty.svg';

import {
  IHandleChangeSelectedSpenders,
  useApprovalsPage,
  useSelectSpendersToRevoke,
  useTableScrollableHeight,
} from './useApprovalsPage';
import {
  ContractApprovalItem,
  AssetApprovalSpender,
  getSpenderApprovalAmount,
  RiskNumMap,
  compareAssetSpenderByAmount,
  compareAssetSpenderByType,
} from '@/utils/approval';
import { ApprovalSpenderItemToBeRevoked } from '@/utils/approve';
import { ellipsisAddress } from '@/ui/utils/address';
import clsx from 'clsx';
import {
  checkCompareContractItem,
  formatTimeFromNow,
  findIndexRevokeList,
  isRiskyContract,
  toRevokeItem,
  encodeRevokeItemIndex,
  getFinalRiskInfo,
  openScanLinkFromChainItem,
  encodeRevokeItem,
  decodeRevokeItem,
  TableSelectResult,
} from './utils';
import { IconWithChain } from '@/ui/component/TokenWithChain';
import { SorterResult } from 'antd/es/table/interface';
import { RevokeApprovalModal } from './components/RevokeApprovalModal';
import { RISKY_ROW_HEIGHT, ROW_HEIGHT } from './constant';
import { RevokeButton, RevokeEIP7702Button } from './components/RevokeButton';
import SearchInput from './components/SearchInput';
import { useInspectRowItem } from './components/ModalDebugRowItem';
import { IS_WINDOWS, KEYRING_CLASS } from '@/constant';
import ApprovalsNameAndAddr, {
  getCellNameAndAddrClasses,
} from './components/NameAndAddr';
import { useSwitchNetTab } from '@/ui/component/PillsSwitch/NetSwitchTabs';
import { useTranslation } from 'react-i18next';
import { useMemoizedFn } from 'ahooks';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import { useThemeMode } from '@/ui/hooks/usePreference';
import { useConfirmRevokeModal } from './components/BatchRevoke/useConfirmRevokeModal';
import { useBatchRevokeModal } from './components/BatchRevoke/useBatchRevokeModal';
import { AssetRow } from './components/AssetRow';
import { SpenderRow } from './components/SpenderRow';
import { CheckboxRow } from './components/CheckboxRow';
import { ChainSelectorButton } from './components/ChainSelectorButton';
import {
  EIP7702Delegated,
  useEIP7702ApprovalsQuery,
} from './useEIP7702Approvals';
import { noop } from 'lodash';
import ChainIcon from '@/ui/component/ChainIcon';

const DEFAULT_SORT_ORDER = 'descend';
function getNextSort(currentSort?: 'ascend' | 'descend' | null) {
  return currentSort === 'ascend' ? 'descend' : ('ascend' as const);
}
const DEFAULT_SORT_ORDER_TUPLE = ['descend', 'ascend'] as const;

function getColumnsForContract({
  sortedInfo,
  selectedRows = [],
  onChangeSelectedContractSpenders,
  t,
  toggleSelectAll,
  isSelectedAll,
  isIndeterminate,
  isDesktop,
}: {
  sortedInfo: SorterResult<ContractApprovalItem>;
  selectedRows: ApprovalSpenderItemToBeRevoked[];
  onChangeSelectedContractSpenders: IHandleChangeSelectedSpenders<ContractApprovalItem>;
  // t: ReturnType<typeof useTranslation>['t']
  toggleSelectAll: () => void;
  t: any;
  isDesktop?: boolean;
} & TableSelectResult) {
  const columnsForContract: ColumnType<ContractApprovalItem>[] = [
    {
      title: () => (
        <CheckboxRow
          onClick={toggleSelectAll}
          isIndeterminate={isIndeterminate}
          isSelected={isSelectedAll}
        />
      ),
      key: 'selection',
      className: 'J_selection',
      render: (_, contractApproval) => {
        const selectedSpenderHosts = contractApproval.list.filter(
          (spenderHost) => {
            return (
              findIndexRevokeList(selectedRows, {
                item: contractApproval,
                spenderHost,
                itemIsContractApproval: true,
              }) > -1
            );
          }
        );

        const isIndeterminate =
          selectedSpenderHosts.length > 0 &&
          selectedSpenderHosts.length < contractApproval.list.length;

        return (
          <CheckboxRow
            onClick={(evt) => {
              evt.stopPropagation();

              const nextSelectAll =
                isIndeterminate || selectedSpenderHosts.length === 0;
              let revokeItems: ApprovalSpenderItemToBeRevoked[] = [];
              if (nextSelectAll) {
                const set = new Set<string>();
                contractApproval.list.forEach((spenderHost) => {
                  const revokeItem = toRevokeItem(
                    contractApproval,
                    spenderHost,
                    true
                  );
                  if (!revokeItem) return;
                  set.add(encodeRevokeItem(revokeItem));
                });
                revokeItems = [...set].map((key) => decodeRevokeItem(key));
              }

              onChangeSelectedContractSpenders({
                approvalItem: contractApproval,
                selectedRevokeItems: revokeItems,
              });
            }}
            isIndeterminate={isIndeterminate}
            isSelected={!!selectedSpenderHosts.length}
          />
        );
      },
      width: 80,
    },
    // Contract
    {
      title: () => (
        <span>
          {/* {'Contract'} */}
          {t('page.approvals.tableConfig.byContracts.columnTitle.contract')}
        </span>
      ),
      key: 'contract',
      dataIndex: 'key',
      render: (_, row, rowIndex) => {
        const chainItem = findChainByServerID(row.chain as Chain['serverId']);
        if (!chainItem) return null;

        const risky = isRiskyContract(row);

        const contractName = row.name || 'Unknown';

        return (
          <div className="flex flex-col justify-between">
            <div className="contract-basic-info flex items-center">
              <IconWithChain
                width="16px"
                height="16px"
                hideConer
                hideChainIcon
                iconUrl={chainItem?.logo || IconUnknown}
                chainServerId={chainItem.serverId}
                noRound={false}
              />

              <ApprovalsNameAndAddr
                className="ml-[6px]"
                {...getCellNameAndAddrClasses(isDesktop)}
                address={row.id}
                chainEnum={chainItem.enum}
                copyIconClass="text-r-neutral-body"
                addressSuffix={
                  <>
                    <Tooltip
                      classNames={{
                        root: 'J-table__tooltip disable-ant-overwrite',
                        container: 'J-tooltip-container',
                        arrow: 'J-tooltip-arrow',
                      }}
                      title={contractName}
                    >
                      <span className="contract-name ml-[4px]">
                        ({row.name || 'Unknown'})
                      </span>
                    </Tooltip>
                    <ThemeIcon
                      onClick={(evt) => {
                        evt.stopPropagation();
                        openScanLinkFromChainItem(chainItem?.scanLink, row.id);
                      }}
                      src={RcIconExternal}
                      className={clsx(
                        'ml-6 w-[16px] h-[16px] cursor-pointer text-r-neutral-body'
                      )}
                    />
                  </>
                }
                openExternal={false}
              />
            </div>

            {risky && (
              <div className="mt-[14px]">
                <Alert
                  className={clsx(
                    'rounded-[4px] px-[8px] py-[3px]',
                    row.risk_level === 'danger'
                      ? 'bg-r-red-default'
                      : 'bg-r-orange-default',
                    `J_risky_${row.risk_level}`,
                    'alert-with-caret'
                  )}
                  icon={
                    <InfoCircleOutlined className="text-white pt-[4px] self-start" />
                  }
                  banner
                  title={
                    <span className="text-12 text-white">{row.risk_alert}</span>
                  }
                  type={'error'}
                />
              </div>
            )}
          </div>
        );
      },
      width: 360,
    },
    // Contract Trust value
    {
      title: (props) => {
        return (
          <span className="inline-flex items-center justify-center">
            {/* {'Contract Trust value'} */}
            {t(
              'page.approvals.tableConfig.byContracts.columnTitle.contractTrustValue'
            )}
            <Tooltip
              classNames={{
                root:
                  'J-table__tooltip tip-column-contract-trust-value disable-ant-overwrite',
                container: 'J-tooltip-container w-[350px]',
                arrow: 'J-tooltip-arrow',
              }}
              title={
                <div className="text-[12px]">
                  <p>
                    {/* Trust value refers to the total asset value approved and
                    exposed to this contract. A low trust value indicates either
                    risk or inactivity for 180 days. */}
                    {t(
                      'page.approvals.tableConfig.byContracts.columnTip.contractTrustValue'
                    )}
                  </p>
                </div>
              }
              // placement='topRight'
              // visible
            >
              <ThemeIcon
                className={clsx(
                  'ml-[4px] w-[12px] h-[12px] relative',
                  IS_WINDOWS && 'top-[1px]',
                  'text-r-neutral-foot'
                )}
                src={RcIconQuestionCC}
              />
            </Tooltip>
          </span>
        );
      },
      key: 'contractTrustValue',
      sortDirections: [...DEFAULT_SORT_ORDER_TUPLE],
      showSorterTooltip: false,
      sorter: (a, b) => {
        const checkResult = checkCompareContractItem(
          a,
          b,
          sortedInfo,
          'contractTrustValue'
        );
        if (checkResult.shouldEarlyReturn)
          return checkResult.keepRiskFirstReturnValue;

        return (
          a.$riskAboutValues.risk_spend_usd_value -
          b.$riskAboutValues.risk_spend_usd_value
        );
      },
      sortOrder:
        sortedInfo.columnKey === 'contractTrustValue' ? sortedInfo.order : null,
      render(_, row) {
        if (row.type !== 'contract') return null;

        const isDanger =
          row.$contractRiskEvaluation.extra.clientSpendScore >=
          RiskNumMap.danger;
        const isWarning =
          !isDanger &&
          row.$contractRiskEvaluation.extra.clientSpendScore >=
            RiskNumMap.warning;

        const isRisk = isDanger || isWarning;

        return (
          <Tooltip
            classNames={{
              root: clsx(
                'J-risk-cell__tooltip disable-ant-overwrite tip-trust-value',
                {
                  'is-warning': isWarning,
                  'is-danger': isDanger,
                }
              ),
              container: 'J-tooltip-container',
              arrow: 'J-tooltip-arrow',
            }}
            title={
              <div className="text-[12px]">
                {isWarning && (
                  <p>
                    {/* {'The contract trust value < $100,000'} */}
                    {t(
                      'page.approvals.tableConfig.byContracts.columnTip.contractTrustValueWarning'
                    )}
                  </p>
                )}
                {isDanger && (
                  <p>
                    {/* {'The contract trust value < $10,000'} */}
                    {t(
                      'page.approvals.tableConfig.byContracts.columnTip.contractTrustValueDanger'
                    )}
                  </p>
                )}
              </div>
            }
            {...(!isDanger &&
              !isWarning && {
                open: false,
              })}
            // // leave here for debug
            // {...(isDanger || isWarning) && {
            //   visible: true,
            // }}
          >
            <span
              className={clsx(isRisk && 'J-risk-cell__text', {
                'is-warning': isWarning,
                'is-danger': isDanger,
              })}
            >
              {formatUsdValue(row.$riskAboutValues.risk_spend_usd_value || 0)}
            </span>
          </Tooltip>
        );
      },
      width: 220,
    },
    // 24h Revoke Trends
    {
      title: () => (
        <span>
          {/* {'24h Revoke Trends'} */}
          {t('page.approvals.tableConfig.byContracts.columnTitle.revokeTrends')}
        </span>
      ),
      key: 'recentRevokes',
      dataIndex: 'revoke_user_count',
      sortDirections: [...DEFAULT_SORT_ORDER_TUPLE],
      showSorterTooltip: false,
      sorter: (a, b) => {
        const checkResult = checkCompareContractItem(
          a,
          b,
          sortedInfo,
          'recentRevokes'
        );
        if (checkResult.shouldEarlyReturn)
          return checkResult.keepRiskFirstReturnValue;

        return (
          a.$riskAboutValues.revoke_user_count -
          b.$riskAboutValues.revoke_user_count
        );
      },
      sortOrder:
        sortedInfo.columnKey === 'recentRevokes' ? sortedInfo.order : null,
      render: (_, row) => {
        if (row.type !== 'contract') return null;

        const isDanger =
          row.$contractRiskEvaluation.extra.clientApprovalScore >=
          RiskNumMap.danger;
        const isWarning =
          !isDanger &&
          row.$contractRiskEvaluation.extra.clientApprovalScore >=
            RiskNumMap.warning;

        const isRisk = isDanger || isWarning;

        return (
          <Tooltip
            classNames={{
              root: clsx(
                'J-risk-cell__tooltip disable-ant-overwrite tip-recent-revokes',
                {
                  'is-warning': isWarning,
                  'is-danger': isDanger,
                }
              ),
              container: 'J-tooltip-container',
              arrow: 'J-tooltip-arrow',
            }}
            title={
              <div className="text-[12px]">
                {isWarning && (
                  <p>
                    Recent revokes are greater than double the number of newly
                    approved users.
                  </p>
                )}
                {isDanger && (
                  <p>
                    Recent revokes are greater than 4 times the number of newly
                    approved users.
                  </p>
                )}
                <p>
                  Newly approved users(24h):{' '}
                  {row.$riskAboutValues.approve_user_count}
                </p>
                <p>
                  Recent revokes(24h): {row.$riskAboutValues.revoke_user_count}
                </p>
              </div>
            }
            {...(!isDanger &&
              !isWarning && {
                open: false,
              })}
            // // leave here for debug
            // {...(isDanger || isWarning) && {
            //   visible: true,
            // }}
          >
            <span
              className={clsx(isRisk && 'J-risk-cell__text', {
                'is-warning': isWarning,
                'is-danger': isDanger,
              })}
            >
              {row.$riskAboutValues.revoke_user_count}
            </span>
          </Tooltip>
        );
      },
      width: 160,
    },
    // My Approval Time
    {
      title: () => (
        <span>
          {t(
            'page.approvals.tableConfig.byContracts.columnTitle.myApprovalTime'
          )}
        </span>
      ),
      key: 'contractApprovalTime',
      dataIndex: 'last_approve_at',
      sortDirections: [...DEFAULT_SORT_ORDER_TUPLE],
      showSorterTooltip: false,
      sorter: (a, b) => {
        const checkResult = checkCompareContractItem(
          a,
          b,
          sortedInfo,
          'contractApprovalTime'
        );
        if (checkResult.shouldEarlyReturn)
          return checkResult.keepRiskFirstReturnValue;

        return (
          a.$riskAboutValues.last_approve_at -
          b.$riskAboutValues.last_approve_at
        );
      },
      sortOrder:
        sortedInfo.columnKey === 'contractApprovalTime'
          ? sortedInfo.order
          : null,
      render: (_, row) => {
        const time = row.$riskAboutValues.last_approve_at;

        return formatTimeFromNow(time ? time * 1e3 : 0);
      },
      width: 140,
    },
    // My Approved Assets
    {
      title: () => (
        <span>
          {/* {'My Approved Assets'} */}
          {t(
            'page.approvals.tableConfig.byContracts.columnTitle.myApprovedAssets'
          )}
        </span>
      ),
      align: 'right',
      className: clsx('J_contracts_last_column', IS_WINDOWS && 'is-windows'),
      key: 'myApprovedAssets',
      dataIndex: 'approve_user_count',
      sortDirections: [...DEFAULT_SORT_ORDER_TUPLE],
      showSorterTooltip: false,
      sorter: (a, b) => {
        const checkResult = checkCompareContractItem(
          a,
          b,
          sortedInfo,
          'myApprovedAssets'
        );
        if (checkResult.shouldEarlyReturn)
          return checkResult.keepRiskFirstReturnValue;

        return a.list.length - b.list.length;
      },
      sortOrder:
        sortedInfo.columnKey === 'myApprovedAssets' ? sortedInfo.order : null,
      render: (_, row) => {
        const spenderHostList = row.list;
        const selectedContracts = spenderHostList.filter((spenderHost) => {
          return (
            findIndexRevokeList(selectedRows, {
              item: row,
              spenderHost,
              itemIsContractApproval: true,
            }) > -1
          );
        });

        return (
          <div className="flex items-center justify-end w-[100%]">
            <span className="block">
              {spenderHostList.length}
              {!selectedContracts.length ? null : (
                <span className="J_selected_count_text ml-[2px]">
                  ({selectedContracts.length})
                </span>
              )}
            </span>

            <ThemeIcon
              className="ml-[4px] text-r-neutral-title1"
              src={RcIconRowArrowRightCC}
            />
          </div>
        );
      },
      width: 200,
    },
  ];

  return columnsForContract;
}

function getColumnsForAsset({
  sortedInfo,
  selectedRows,
  t,
  toggleSelectAll,
  isSelectedAll,
  isIndeterminate,
  isDesktop,
}: {
  sortedInfo: SorterResult<AssetApprovalSpender>;
  selectedRows: ApprovalSpenderItemToBeRevoked[];
  // t: ReturnType<typeof useTranslation>['t']
  t: any;
  toggleSelectAll: () => void;
  isDesktop?: boolean;
} & TableSelectResult) {
  const isSelected = (record: AssetApprovalSpender) => {
    return (
      findIndexRevokeList(selectedRows, {
        item: record.$assetContract!,
        spenderHost: record.$assetToken!,
        assetApprovalSpender: record,
      }) > -1
    );
  };

  const columnsForAsset: ColumnType<AssetApprovalSpender>[] = [
    {
      key: 'selection',
      title: () => (
        <CheckboxRow
          onClick={toggleSelectAll}
          isIndeterminate={isIndeterminate}
          isSelected={isSelectedAll}
        />
      ),
      render: (_, spender) => {
        return <CheckboxRow isSelected={isSelected(spender)} />;
      },
      width: 80,
    },
    // Asset
    {
      title: () => (
        <span>
          {t('page.approvals.tableConfig.byAssets.columnTitle.asset')}
        </span>
      ),
      key: 'asset',
      dataIndex: 'key',
      render: (_, row) => <AssetRow asset={row.$assetParent} />,
      width: 200,
    },
    // Type
    {
      title: () => (
        <span>
          {/* {'Type'} */}
          {t('page.approvals.tableConfig.byAssets.columnTitle.type')}
        </span>
      ),
      key: 'assetType',
      dataIndex: 'type',
      sortDirections: [...DEFAULT_SORT_ORDER_TUPLE],
      showSorterTooltip: false,
      sorter: (a, b) => {
        let comparison = compareAssetSpenderByType(a, b);
        if (comparison) return comparison;

        comparison = compareAssetSpenderByAmount(a, b);
        const isColumnAsc =
          sortedInfo.columnKey === 'assetType' && sortedInfo.order === 'ascend';

        return isColumnAsc ? -comparison : comparison;
      },
      sortOrder: sortedInfo.columnKey === 'assetType' ? sortedInfo.order : null,
      render: (_, row) => {
        const asset = row.$assetParent;
        if (!asset) return null;

        if (asset.type === 'nft') {
          const chainItem = findChainByServerID(
            asset.chain as Chain['serverId']
          );

          const imgNode = (
            <ThemeIcon
              onClick={(evt) => {
                evt.stopPropagation();
                openScanLinkFromChainItem(chainItem?.scanLink, asset.id);
              }}
              src={RcIconExternal}
              className={clsx(
                'ml-6 w-[16px] h-[16px] cursor-pointer text-r-neutral-body'
              )}
            />
          );

          if (asset.nftContract) {
            return (
              <span className="capitalize inline-flex items-center">
                Collection
                {imgNode}
              </span>
            );
          } else if (asset.nftToken) {
            return (
              <span className="capitalize inline-flex items-center">
                NFT
                {imgNode}
              </span>
            );
          }
        }

        return <span className="capitalize">{asset.type}</span>;
      },
      width: 140,
    },
    // Approved Amount
    {
      title: () => (
        <span>
          {/* {'Approved Amount'} */}
          {t('page.approvals.tableConfig.byAssets.columnTitle.approvedAmount')}
        </span>
      ),
      key: 'approvedAmount',
      dataIndex: 'key',
      sortDirections: [...DEFAULT_SORT_ORDER_TUPLE],
      showSorterTooltip: false,
      sorter: (a, b) => compareAssetSpenderByAmount(a, b),
      sortOrder:
        sortedInfo.columnKey === 'approvedAmount' ? sortedInfo.order : null,
      render: (_, spender) => {
        const asset = spender.$assetParent;
        if (!asset) return null;

        const spendValues = getSpenderApprovalAmount(spender);

        return (
          <div className="text-14 overflow-hidden">
            <div>
              <Tooltip
                classNames={{
                  root: 'J-table__tooltip disable-ant-overwrite',
                  container: 'J-tooltip-container',
                  arrow: 'J-tooltip-arrow',
                }}
                // Approved Amount
                title={t(
                  'page.approvals.tableConfig.byAssets.columnCell.approvedAmount.tipApprovedAmount'
                )}
                align={{ offset: [0, -5] }}
                arrow={{ pointAtCenter: true }}
              >
                <span className="text-r-neutral-title-1 truncate block">
                  {spendValues.displayAmountText}
                </span>
              </Tooltip>
            </div>
            <div className="mt-4">
              <Tooltip
                classNames={{
                  root: 'J-table__tooltip disable-ant-overwrite',
                  container: 'J-tooltip-container',
                  arrow: 'J-tooltip-arrow',
                }}
                // My Balance
                title={t(
                  'page.approvals.tableConfig.byAssets.columnCell.approvedAmount.tipMyBalance'
                )}
                align={{ offset: [0, -5] }}
                arrow={{ pointAtCenter: true }}
              >
                <span className="text-r-neutral-foot">
                  {spendValues.displayBalanceText}
                </span>
              </Tooltip>
            </div>
          </div>
        );
      },
      width: 160,
    },
    // Approved Spender
    {
      title: () => (
        <span>
          {/* {'Approved Spender'} */}
          {t('page.approvals.tableConfig.byAssets.columnTitle.approvedSpender')}
        </span>
      ),
      key: 'approveSpender',
      dataIndex: 'key',
      render: (_, spender) => (
        <SpenderRow
          spender={spender}
          {...getCellNameAndAddrClasses(isDesktop)}
        />
      ),
      width: 380,
    },
    // My Approval Time
    {
      title: () => (
        <span className="pl-[20px]">
          {/* {'My Approval Time'} */}
          {t('page.approvals.tableConfig.byAssets.columnTitle.myApprovalTime')}
        </span>
      ),
      key: 'assetApproveTime',
      dataIndex: 'key',
      sortDirections: [...DEFAULT_SORT_ORDER_TUPLE],
      showSorterTooltip: false,
      sorter: (a, b) => (a.last_approve_at || 0) - (b.last_approve_at || 0),
      sortOrder:
        sortedInfo.columnKey === 'assetApproveTime' ? sortedInfo.order : null,
      render: (_, row) => {
        const time = row.last_approve_at;

        return formatTimeFromNow(time ? time * 1e3 : 0);
      },
      width: 160 + 20 + 20,
    },
  ];

  return columnsForAsset;
}

function getColumnsForEIP7702({
  selectedRows = [],
  t,
  toggleSelectAll,
  isSelectedAll,
  isIndeterminate,
  isDesktop,
}: {
  selectedRows: EIP7702Delegated[];
  onChangeSelected: (item: EIP7702Delegated[]) => void;
  t: ReturnType<typeof useTranslation>['t'];
  toggleSelectAll: () => void;
  isDesktop?: boolean;
} & TableSelectResult) {
  const columnsForContract: ColumnType<EIP7702Delegated>[] = [
    {
      title: () => (
        <CheckboxRow
          onClick={toggleSelectAll}
          isIndeterminate={isIndeterminate}
          isSelected={isSelectedAll}
        />
      ),
      key: 'selection',
      className: 'J_selection',
      render: (_, record) => {
        const selected =
          selectedRows?.findIndex(
            (e) =>
              isSameAddress(e.address, record.address) &&
              e.chain === record.chain &&
              e.delegatedAddress === record.delegatedAddress
          ) > -1;
        return <CheckboxRow isSelected={!!selected} />;
      },
      width: 80,
    },
    {
      title: () => (
        <span className="text-r-neutral-body text-13">
          {t('page.approvals.tableConfig.byEIP7702.columnTitle.currentAddress')}
        </span>
      ),
      key: 'address',
      dataIndex: 'address',
      render: (_, row, rowIndex) => {
        return (
          <span>
            {ellipsisAddress(row.address)}{' '}
            {row.alias ? (
              <span className="text-r-neutral-foot text-14">({row.alias})</span>
            ) : null}
          </span>
        );
      },
      width: 600,
    },
    {
      title: () => (
        <div className="flex justify-end pr-20 text-r-neutral-body text-13">
          {t(
            'page.approvals.tableConfig.byEIP7702.columnTitle.delegatedAddress'
          )}
        </div>
      ),
      key: 'address',
      dataIndex: 'address',
      render: (_, row, rowIndex) => {
        const chainItem = findChainByEnum(row.chain as Chain['serverId']);

        if (!chainItem) return null;

        return (
          <div className="flex items-center justify-end pr-20 w-full">
            <IconWithChain
              width="18px"
              height="18px"
              hideConer
              hideChainIcon
              iconUrl={chainItem?.logo || IconUnknown}
              chainServerId={chainItem.serverId}
              noRound={false}
            />
            <ApprovalsNameAndAddr
              className="ml-[6px]"
              {...getCellNameAndAddrClasses(isDesktop)}
              address={row.delegatedAddress || ''}
              chainEnum={chainItem?.enum}
              copyIconClass="text-r-neutral-body"
              addressSuffix={null}
              tooltipAliasName={false}
              openExternal={true}
              copyIcon={true}
            />
          </div>
        );
      },
      width: 480,
      // width: 380,
    },
  ];

  return columnsForContract;
}

const getRowHeight = (row: ContractApprovalItem) => {
  if (isRiskyContract(row)) return RISKY_ROW_HEIGHT;

  return ROW_HEIGHT;
};

const getRowKey = (record: ContractApprovalItem, rowIndex: number) => {
  return `${rowIndex}-${record.id}`;
};

const getCellClassName = (
  ctx: IVirtualTableCellPayload<ContractApprovalItem>,
  selectedRows: ApprovalSpenderItemToBeRevoked[]
) => {
  const riskResult = getFinalRiskInfo(ctx.record);

  return clsx(
    riskResult.isServerRisk && 'is-contract-row__risky',
    //check is current row is selected
    ctx.record.list.some((spenderHost) => {
      return (
        findIndexRevokeList(selectedRows, {
          item: ctx.record,
          spenderHost,
          itemIsContractApproval: true,
        }) > -1
      );
    }) && 'is-selected-row-cell'
    // riskResult.isServerDanger && 'is-contract-row__danger',
    // riskResult.isServerWarning && 'is-contract-row__warning'
  );
};

const getCellClassNameForAsset = (
  ctx: IVirtualTableCellPayload<AssetApprovalSpender>,
  selectedRows: ApprovalSpenderItemToBeRevoked[]
) => {
  // check if current row is selected
  const isSelected =
    findIndexRevokeList(selectedRows, {
      item: ctx.record.$assetContract!,
      spenderHost: ctx.record.$assetToken!,
      assetApprovalSpender: ctx.record,
    }) > -1;

  return clsx(isSelected && 'is-selected-row-cell');
};

type PageTableProps<
  T extends ContractApprovalItem | AssetApprovalSpender | EIP7702Delegated
> = {
  isDarkTheme?: boolean;
  isLoading: boolean;
  emptyStatus?: 'none' | 'no-matched' | false;
  dataSource: T[];
  containerHeight: number;
  selectedRows: ApprovalSpenderItemToBeRevoked[];
  onClickRow?: HandleClickTableRow<T>;
  className?: string;
  toggleAllAssetRevoke?: (list: AssetApprovalSpender[]) => void;
  toggleAllContractRevoke?: (list: ContractApprovalItem[]) => void;
  isDesktop?: boolean;
} & TableSelectResult;
function TableByContracts({
  isDarkTheme,
  isLoading,
  emptyStatus,
  dataSource,
  containerHeight,
  selectedRows = [],
  onClickRow,
  className,
  onChangeSelectedContractSpenders,
  toggleAllContractRevoke,
  isSelectedAll,
  isIndeterminate,
  isDesktop,
}: PageTableProps<ContractApprovalItem> & {
  onChangeSelectedContractSpenders: IHandleChangeSelectedSpenders<ContractApprovalItem>;
}) {
  const [sortedInfo, setSortedInfo] = useState<
    SorterResult<ContractApprovalItem>
  >({
    columnKey: 'contractTrustValue',
    order: 'ascend',
  });

  const handleChange: TableProps<ContractApprovalItem>['onChange'] = useCallback(
    (pagination, filters, sorter) => {
      // only one column sorts at a time, so antd passes a single result
      const current = Array.isArray(sorter) ? sorter[0] : sorter;
      setSortedInfo((prev) => ({
        ...current,
        order: current?.order ?? getNextSort(prev.order) ?? DEFAULT_SORT_ORDER,
      }));
    },
    []
  );

  const { onClickRowInspection } = useInspectRowItem(onClickRow);

  const { t } = useTranslation();

  const columnsForContracts = useMemo(() => {
    return getColumnsForContract({
      selectedRows,
      sortedInfo: sortedInfo,
      onChangeSelectedContractSpenders,
      toggleSelectAll: () => toggleAllContractRevoke?.(dataSource),
      isSelectedAll,
      isIndeterminate,
      t,
      isDesktop,
    });
  }, [
    dataSource,
    t,
    selectedRows,
    sortedInfo,
    onChangeSelectedContractSpenders,
    toggleAllContractRevoke,
    isSelectedAll,
    isIndeterminate,
    isDesktop,
  ]);

  return (
    <VirtualTable<ContractApprovalItem>
      isDesktop={isDesktop}
      loading={isLoading}
      className={clsx(className, 'J_table_by_contracts', isDarkTheme && 'dark')}
      markHoverRow={false}
      columns={columnsForContracts}
      sortedInfo={sortedInfo}
      emptyText={
        emptyStatus === 'no-matched'
          ? t('page.approvals.component.table.bodyEmpty.noMatchText')
          : t('page.approvals.component.table.bodyEmpty.noDataText')
      }
      dataSource={dataSource}
      scroll={{ y: containerHeight, x: '100%' }}
      onClickRow={onClickRowInspection}
      getRowHeight={getRowHeight}
      getRowKey={getRowKey}
      getCellClassName={(ctx) => getCellClassName(ctx, selectedRows)}
      onChange={handleChange}
    />
  );
}

function TableByAssetSpenders({
  isLoading,
  emptyStatus,
  dataSource,
  containerHeight,
  onClickRow,
  selectedRows = [],
  className,
  toggleAllAssetRevoke,
  isSelectedAll,
  isIndeterminate,
  isDesktop,
}: PageTableProps<AssetApprovalSpender>) {
  const [sortedInfo, setSortedInfo] = useState<
    SorterResult<AssetApprovalSpender>
  >({
    columnKey: 'assetApproveTime',
    order: DEFAULT_SORT_ORDER,
  });

  const handleChange: TableProps<AssetApprovalSpender>['onChange'] = useCallback(
    (pagination, filters, sorter) => {
      // only one column sorts at a time, so antd passes a single result
      const current = Array.isArray(sorter) ? sorter[0] : sorter;
      setSortedInfo((prev) => ({
        ...current,
        order: current?.order ?? getNextSort(prev.order) ?? DEFAULT_SORT_ORDER,
      }));
    },
    []
  );

  const { onClickRowInspection } = useInspectRowItem(onClickRow);
  const { t } = useTranslation();

  const toggleSelectAll = () => toggleAllAssetRevoke?.(dataSource);

  return (
    <VirtualTable<AssetApprovalSpender>
      isDesktop={isDesktop}
      loading={isLoading}
      className={clsx(className, 'J_table_by_assets')}
      markHoverRow={false}
      columns={getColumnsForAsset({
        sortedInfo: sortedInfo,
        selectedRows,
        toggleSelectAll,
        isSelectedAll,
        isIndeterminate,
        t,
        isDesktop,
      })}
      sortedInfo={sortedInfo}
      emptyText={
        emptyStatus === 'no-matched'
          ? t('page.approvals.component.table.bodyEmpty.noMatchText')
          : t('page.approvals.component.table.bodyEmpty.noDataText')
      }
      dataSource={dataSource}
      scroll={{ y: containerHeight, x: '100%' }}
      onClickRow={onClickRowInspection}
      getCellClassName={(ctx) => getCellClassNameForAsset(ctx, selectedRows)}
      // getRowHeight={(row) => ROW_HEIGHT}
      onChange={handleChange}
    />
  );
}

function TableByEIP7702({
  isLoading,
  emptyStatus,
  dataSource,
  containerHeight,
  selectedRows = [],
  onClickRow,
  className,
  toggleSelectAll,
  isSelectedAll,
  isIndeterminate,
  isActive,
  isDesktop,
}: {
  isDarkTheme?: boolean;
  isLoading: boolean;
  emptyStatus?: 'none' | 'no-matched' | '7702' | false;
  dataSource: EIP7702Delegated[];
  containerHeight: number;
  selectedRows: EIP7702Delegated[];
  onClickRow?: HandleClickTableRow<EIP7702Delegated>;
  className?: string;
  toggleSelectAll: () => void;
  isActive?: boolean;
  isDesktop?: boolean;
} & TableSelectResult) {
  const [sortedInfo, setSortedInfo] = useState<SorterResult<EIP7702Delegated>>({
    columnKey: 'address',
    order: DEFAULT_SORT_ORDER,
  });
  const { t } = useTranslation();
  const { onClickRowInspection } = useInspectRowItem(onClickRow || noop);

  // const toggleSelectAll = toggleSelectAll;

  return (
    <>
      {isActive ? (
        <div className="mb-20">
          <div className="mt-20 mb-10 text-14 font-semibold text-r-neutral-body">
            {t('page.approvals.component.EIP7702SupportChains')}
          </div>
          <div className="flex items-center flex-wrap gap-[12px]">
            {getEIP7702RevokeSupportedChains().map((e) => {
              const chainInfo = findChainByEnum(e);
              if (!chainInfo) return null;
              return (
                <div
                  key={e}
                  className="h-[36px] px-12 py-8 flex items-center justify-center gap-[8px] text-r-neutral-body font-medium bg-r-neutral-card1 rounded-[16px]"
                >
                  <ChainIcon
                    chain={e}
                    size="small"
                    tooltipProps={{
                      open: false,
                    }}
                  />
                  {chainInfo.name}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      <VirtualTable<EIP7702Delegated>
        isDesktop={isDesktop}
        loading={isLoading}
        className={clsx(className, 'J_table_by_eip_7702')}
        markHoverRow={false}
        columns={getColumnsForEIP7702({
          // sortedInfo,
          selectedRows,
          onChangeSelected: (item: EIP7702Delegated[]) => {},
          toggleSelectAll,
          isSelectedAll,
          isIndeterminate,
          t,
          isDesktop,
        })}
        sortedInfo={sortedInfo}
        emptyText={
          emptyStatus === '7702'
            ? t('page.approvals.component.table.bodyEmpty.7702')
            : emptyStatus === 'no-matched'
            ? t('page.approvals.component.table.bodyEmpty.noMatchText')
            : t('page.approvals.component.table.bodyEmpty.noDataText')
        }
        dataSource={dataSource}
        scroll={{ y: containerHeight, x: '100%' }}
        onClickRow={onClickRowInspection}

        // getRowHeight={(row) => ROW_HEIGHT}
        // onChange={handleChange}
      />
    </>
  );
}

export const ApprovalsTabPane = ({
  isDesktop = true,
  desktopChain,
  header,
}: {
  isDesktop?: boolean;
  desktopChain?: CHAINS_ENUM;
  header?: React.ReactNode;
}) => {
  const { t } = useTranslation();

  const { selectedTab, onTabChange } = useSwitchNetTab();
  const isShowTestnet = false;

  const { isDarkTheme } = useThemeMode();
  const [_chain, setChain] = React.useState<CHAINS_ENUM>();

  const chain = isDesktop ? desktopChain : _chain;

  const {
    isLoading,
    loadApprovals,
    searchKw: contractOrAssetsSearchKw,
    setSearchKw: setContractOrAssetsSearchKw,
    account,
    displaySortedContractList,
    contractEmptyStatus,
    displaySortedAssetsList,
    assetEmptyStatus,

    filterType,
    setFilterType,
  } = useApprovalsPage({ isTestnet: selectedTab === 'testnet', chain });

  const [tab, setTab] = React.useState<typeof filterType | 'eip-7702'>(
    filterType
  );

  const {
    isLoading: eip7702Loading,
    data: delegationAddresses,
    searchEIP7702Kw,
    setSearchEIP7702Kw,
    selectedRows: eip7702SelectedRows,
    setSelectedRows: setEIP7702SelectedRows,
    handleEIP7702Revoke,
  } = useEIP7702ApprovalsQuery({ isActive: tab === 'eip-7702', chain });

  const [searchKw, setSearchKw] = useMemo(() => {
    return tab === 'eip-7702'
      ? [searchEIP7702Kw, setSearchEIP7702Kw]
      : [contractOrAssetsSearchKw, setContractOrAssetsSearchKw];
  }, [
    tab,
    searchEIP7702Kw,
    setSearchEIP7702Kw,
    contractOrAssetsSearchKw,
    setContractOrAssetsSearchKw,
  ]);

  useEffect(() => {
    loadApprovals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTab]);

  const { yValue } = useTableScrollableHeight({ isShowTestnet });

  const [visibleRevokeModal, setVisibleRevokeModal] = React.useState(false);
  const [
    selectedContract,
    setSelectedContract,
  ] = React.useState<ContractApprovalItem>();
  const selectedContractKey = useMemo(() => {
    return selectedContract ? encodeRevokeItemIndex(selectedContract) : '';
  }, [selectedContract]);
  const handleClickContractRow: HandleClickTableRow<ContractApprovalItem> = React.useCallback(
    (ctx) => {
      setSelectedContract(ctx.record);
      setVisibleRevokeModal(true);
    },
    []
  );

  const {
    handleClickAssetRow,
    contractRevokeMap,
    contractRevokeList,
    contractSelectResult,
    assetRevokeList,
    assetSelectResult,
    revokeSummary,
    patchContractRevokeMap,
    clearRevoke,
    onChangeSelectedContractSpenders,
    toggleAllAssetRevoke,
    toggleAllContractRevoke,
  } = useSelectSpendersToRevoke({
    filterType,
    displaySortedContractList,
    displaySortedAssetsList,
  });

  const wallet = useWallet();
  const handleRevoke = React.useCallback(async () => {
    return wallet
      .revoke({ list: revokeSummary.currentRevokeList })
      .then(() => {
        setVisibleRevokeModal(false);
        clearRevoke();
      })
      .catch((err) => {
        console.log(err);
      });
  }, [wallet, clearRevoke, revokeSummary.currentRevokeList]);

  const batchRevokeModal = useBatchRevokeModal({
    accountType: account?.type,
    revokeList: revokeSummary.currentRevokeList,
    dataSource: displaySortedAssetsList,
    onDone: () => {
      loadApprovals();
      clearRevoke();
    },
    onClose: (needUpdate) => {
      if (needUpdate) {
        loadApprovals();
        clearRevoke();
      }
    },
    isDesktop,
  });
  const confirmRevokeModal = useConfirmRevokeModal({
    revokeListCount: revokeSummary.currentRevokeList.length,
    onBatchRevoke: () => batchRevokeModal.show(),
    onRevokeOneByOne: () => handleRevoke(),
    accountType: account?.type,
    isDesktop,
  });
  const enableBatchRevoke = React.useMemo(() => {
    return (
      account?.type === KEYRING_CLASS.PRIVATE_KEY ||
      account?.type === KEYRING_CLASS.MNEMONIC ||
      account?.type === KEYRING_CLASS.HARDWARE.LEDGER
    );
  }, [account]);
  const onRevoke = React.useCallback(() => {
    if (revokeSummary.currentRevokeList.length > 1 && enableBatchRevoke) {
      confirmRevokeModal.show();
    } else {
      handleRevoke();
    }
  }, [
    revokeSummary.currentRevokeList.length,
    confirmRevokeModal,
    handleRevoke,
    enableBatchRevoke,
  ]);

  const stickyElRef = useRef<HTMLDivElement>(null);

  const handleScroll = useMemoizedFn(() => {
    if (!stickyElRef.current) {
      return;
    }
    const rect = stickyElRef.current?.getBoundingClientRect();
    const clientHeight = document.documentElement.clientHeight;
    if (rect.bottom > clientHeight - 96) {
      stickyElRef.current.classList.add('is-sticky');
    } else {
      stickyElRef.current.classList.remove('is-sticky');
    }
  });

  useEffect(() => {
    if (!isLoading) {
      setTimeout(() => {
        handleScroll();
      }, 500);
    }
  }, [handleScroll, isLoading]);

  useEffect(() => {
    const $scrollContainer = document.querySelector('.js-scroll-element');
    if (!$scrollContainer) {
      return;
    }

    $scrollContainer.addEventListener('scroll', handleScroll);

    return () => {
      $scrollContainer.removeEventListener('scroll', handleScroll);
    };
  }, [handleScroll]);

  return (
    <div
      className={clsx(
        {
          'with-switchnet-tabs': isShowTestnet && !isDesktop,
        },
        'w-full max-w-full flex'
      )}
    >
      <div
        className={clsx(
          isDesktop
            ? 'desktop-approvals-manager approvals-manager-desktop'
            : 'approvals-manager'
        )}
      >
        {header}

        {selectedTab === 'mainnet' ? (
          <>
            <main className="relative w-full max-w-full">
              {isDesktop ? (
                <div className="approvals-manager__table-tools">
                  <PillsSwitch
                    value={tab}
                    options={
                      [
                        {
                          key: 'contract',
                          // 'By Contracts'
                          label: t('page.approvals.tab-switch.contract'),
                        },
                        {
                          key: 'assets',
                          // 'By Assets'
                          label: t('page.approvals.tab-switch.assets'),
                        },
                        {
                          key: 'eip-7702',
                          // 'By EIP-7702'
                          label: `${t('page.approvals.tab-switch.eip-7702')} (${
                            delegationAddresses?.length || 0
                          })`,
                        },
                      ] as const
                    }
                    onTabChange={(key) => {
                      setTab(key);
                      if (key !== 'eip-7702') {
                        setFilterType(key);
                      }
                    }}
                    className={clsx(
                      'bg-rb-neutral-bg-0 rounded-[10px] p-[2px] h-[30px]'
                    )}
                    itemClassname="text-[12px] leading-[14px] font-medium px-[12px] py-[6px] w-auto rounded-[8px]"
                    itemClassnameActive={
                      'text-rb-neutral-InvertHighlight bg-rb-neutral-foot dark:bg-rb-neutral-bg-4'
                    }
                    itemClassnameInActive={'text-rb-neutral-foot'}
                  />

                  <div className="flex items-center gap-x-12">
                    <SearchInput
                      value={searchKw}
                      onChange={(e) => setSearchKw(e.target.value)}
                      prefix={<img src={IconSearch} />}
                      className="search-input"
                      suffix={<span />}
                      placeholder={t('page.approvals.search.placeholder', {
                        type: tab !== 'assets' ? 'contract' : 'assets',
                      })}
                    />
                  </div>
                </div>
              ) : (
                <div className="approvals-manager__table-tools">
                  <PillsSwitch
                    value={tab}
                    options={
                      [
                        {
                          key: 'contract',
                          // 'By Contracts'
                          label: t('page.approvals.tab-switch.contract'),
                        },
                        {
                          key: 'assets',
                          // 'By Assets'
                          label: t('page.approvals.tab-switch.assets'),
                        },
                        {
                          key: 'eip-7702',
                          // 'By EIP-7702'
                          label: `${t('page.approvals.tab-switch.eip-7702')} (${
                            delegationAddresses?.length || 0
                          })`,
                        },
                      ] as const
                    }
                    onTabChange={(key) => {
                      setTab(key);
                      if (key !== 'eip-7702') {
                        setFilterType(key);
                      }
                    }}
                    className={clsx(
                      isDesktop &&
                        'bg-transparent p-2 rounded-[8px] border-[0.5px] border-solid border-rabby-neutral-line'
                    )}
                    itemClassname="text-[15px] w-[128px] h-[40px]"
                    itemClassnameActive={
                      isDesktop
                        ? 'bg-r-blue-light1 rounded-[6px]'
                        : 'bg-r-neutral-bg-1'
                    }
                    itemClassnameInActive={
                      'text-r-neutral-body hover:text-r-blue-default'
                    }
                  />

                  <div className="flex items-center gap-x-12">
                    <SearchInput
                      value={searchKw}
                      onChange={(e) => setSearchKw(e.target.value)}
                      prefix={<img src={IconSearch} />}
                      className="search-input"
                      suffix={<span />}
                      placeholder={t('page.approvals.search.placeholder', {
                        type: tab !== 'assets' ? 'contract' : 'assets',
                      })}
                    />

                    <ChainSelectorButton
                      large
                      chain={chain}
                      setChain={setChain}
                    />
                  </div>
                </div>
              )}

              <div className="approvals-manager__table-wrapper">
                <TableByContracts
                  isDarkTheme={isDarkTheme}
                  isLoading={isLoading}
                  className={tab === 'contract' ? '' : 'hidden'}
                  containerHeight={yValue}
                  emptyStatus={contractEmptyStatus}
                  dataSource={displaySortedContractList}
                  onClickRow={handleClickContractRow}
                  onChangeSelectedContractSpenders={
                    onChangeSelectedContractSpenders
                  }
                  selectedRows={contractRevokeList}
                  toggleAllContractRevoke={toggleAllContractRevoke}
                  isSelectedAll={contractSelectResult.isSelectedAll}
                  isIndeterminate={contractSelectResult.isIndeterminate}
                  isDesktop={isDesktop}
                />

                <TableByAssetSpenders
                  className={tab === 'assets' ? '' : 'hidden'}
                  isLoading={isLoading}
                  containerHeight={yValue}
                  emptyStatus={assetEmptyStatus}
                  dataSource={displaySortedAssetsList}
                  selectedRows={assetRevokeList}
                  onClickRow={handleClickAssetRow}
                  toggleAllAssetRevoke={toggleAllAssetRevoke}
                  isSelectedAll={assetSelectResult.isSelectedAll}
                  isIndeterminate={assetSelectResult.isIndeterminate}
                  isDesktop={isDesktop}
                />

                <TableByEIP7702
                  isActive={tab === 'eip-7702'}
                  className={tab === 'eip-7702' ? '' : 'hidden'}
                  isLoading={eip7702Loading}
                  containerHeight={yValue}
                  emptyStatus={delegationAddresses?.length ? false : '7702'}
                  dataSource={delegationAddresses || []}
                  selectedRows={eip7702SelectedRows}
                  onClickRow={(ctx) => {
                    console.log('ctx', ctx.record);
                    setEIP7702SelectedRows((pre) => {
                      const index = pre.findIndex(
                        (item) =>
                          item.address === ctx.record.address &&
                          item.chain === ctx.record.chain &&
                          item.delegatedAddress === ctx.record.delegatedAddress
                      );
                      if (index > -1) {
                        // If already selected, remove from selection
                        return pre.filter((_, i) => i !== index);
                      }
                      // Otherwise, add to selection
                      return [...pre, ctx.record];
                    });
                  }}
                  toggleSelectAll={() => {
                    setEIP7702SelectedRows((pre) =>
                      pre.length === delegationAddresses.length
                        ? []
                        : delegationAddresses
                    );
                  }}
                  isSelectedAll={
                    delegationAddresses?.length ===
                      eip7702SelectedRows.length &&
                    eip7702SelectedRows.length > 0
                  }
                  isIndeterminate={
                    eip7702SelectedRows.length > 0 &&
                    delegationAddresses?.length > 0 &&
                    eip7702SelectedRows?.length < delegationAddresses?.length
                  }
                  isDesktop={isDesktop}
                />
              </div>
              {selectedContract && tab !== 'eip-7702' ? (
                <RevokeApprovalModal
                  item={selectedContract}
                  visible={visibleRevokeModal}
                  onClose={() => {
                    setVisibleRevokeModal(false);
                  }}
                  onConfirm={(list) => {
                    patchContractRevokeMap(selectedContractKey, list);
                  }}
                  revokeList={contractRevokeMap[selectedContractKey]}
                />
              ) : null}
              {batchRevokeModal.node}
              {!isLoading && isDesktop && (
                <div className="sticky-footer-container" ref={stickyElRef}>
                  <div className="sticky-footer-inner py-[16px] text-center">
                    {tab === 'eip-7702' ? (
                      <>
                        <RevokeEIP7702Button
                          onRevoke={handleEIP7702Revoke}
                          selectedCount={eip7702SelectedRows.length || 0}
                        />
                      </>
                    ) : (
                      <RevokeButton
                        revokeSummary={revokeSummary}
                        enableBatchRevoke={enableBatchRevoke}
                        onRevoke={onRevoke}
                      />
                    )}
                  </div>
                </div>
              )}
            </main>
            {!isDesktop && (
              <div className="sticky-footer">
                {tab === 'eip-7702' ? (
                  <RevokeEIP7702Button
                    onRevoke={handleEIP7702Revoke}
                    selectedCount={eip7702SelectedRows.length || 0}
                  />
                ) : (
                  <RevokeButton
                    revokeSummary={revokeSummary}
                    enableBatchRevoke={enableBatchRevoke}
                    onRevoke={onRevoke}
                  />
                )}
              </div>
            )}
          </>
        ) : (
          <div className="mt-[20px] rounded-[8px] bg-r-neutral-card1 pt-[145px] pb-[175px] flex flex-col items-center w-full">
            <RcIconEmpty />
            <div className="mt-[4px] text-r-neutral-foot text-[14px] leading-[20px]">
              {t('global.notSupportTesntnet')}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
