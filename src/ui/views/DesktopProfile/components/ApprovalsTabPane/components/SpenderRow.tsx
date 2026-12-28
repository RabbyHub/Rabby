import React from 'react';
import { Chain } from '@/types/chain';
import { findChainByServerID } from '@/utils/chain';
import IconUnknown from 'ui/assets/icon-unknown-1.svg';
import { IconWithChain } from '@/ui/component/TokenWithChain';
import { AssetApprovalSpender, SpenderInTokenApproval } from '@/utils/approval';
import ApprovalsNameAndAddr from './NameAndAddr';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import { openScanLinkFromChainItem } from '@/ui/utils/approvals/scanLink';
import { ReactComponent as RcIconExternal } from '../icons/icon-share-cc.svg';
import clsx from 'clsx';
import { Permit2Badge } from './Badges';
import { Tooltip } from 'antd';

export const SpenderRow: React.FC<{
  spender: AssetApprovalSpender;
  hasPermit2Badge?: boolean;
  hasCopyIcon?: boolean;
  hasExternalIcon?: boolean;
  iconSize?: number;
  nameClass?: string;
  addressClass?: string;
}> = ({
  spender,
  hasPermit2Badge = true,
  hasCopyIcon = true,
  hasExternalIcon = true,
  iconSize = 18,
  nameClass,
  addressClass,
}) => {
  const asset = spender.$assetParent;
  if (!asset) return null;
  const chainItem = findChainByServerID(asset.chain as Chain['serverId']);
  // if (!chainItem) return null;

  // it maybe null
  const protocol = spender.protocol;

  const protocolName = protocol?.name || 'Unknown';

  return (
    <div className="flex items-center">
      <IconWithChain
        width={iconSize + 'px'}
        height={iconSize + 'px'}
        hideConer
        hideChainIcon
        iconUrl={chainItem?.logo || IconUnknown}
        chainServerId={asset?.chain}
        noRound={asset.type === 'nft'}
      />
      <ApprovalsNameAndAddr
        className="ml-[6px]"
        nameClass={nameClass}
        addressClass={addressClass}
        address={spender.id || ''}
        chainEnum={chainItem?.enum}
        copyIconClass="text-r-neutral-body"
        addressSuffix={
          <>
            <Tooltip
              classNames={{
                root: 'J-table__tooltip disable-ant-overwrite',
                container: 'J-tooltip-container',
                arrow: 'J-tooltip-arrow',
              }}
              title={protocolName}
            >
              <span className="contract-name ml-[4px]">({protocolName})</span>
            </Tooltip>
            {hasExternalIcon && (
              <ThemeIcon
                onClick={(evt) => {
                  evt.stopPropagation();
                  openScanLinkFromChainItem(chainItem?.scanLink, spender.id);
                }}
                src={RcIconExternal}
                className={clsx(
                  'ml-6 w-[16px] h-[16px] cursor-pointer text-r-neutral-body'
                )}
              />
            )}
          </>
        }
        tooltipAliasName
        openExternal={false}
        copyIcon={hasCopyIcon}
      />
      {spender.$assetContract?.type === 'contract' && hasPermit2Badge && (
        <Permit2Badge
          className="ml-[8px]"
          contractSpender={spender as SpenderInTokenApproval}
        />
      )}
    </div>
  );
};
