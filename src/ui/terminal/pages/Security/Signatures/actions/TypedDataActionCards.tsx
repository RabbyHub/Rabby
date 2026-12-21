import React, { useMemo } from 'react';
import BigNumber from 'bignumber.js';
import type {
  ActionRequireData,
  ApproveTokenRequireData,
  BatchApproveTokenRequireData,
  ContractRequireData,
  MultiSigRequireData,
  ParsedTypedDataActionData,
  SwapTokenOrderRequireData,
} from '@rabby-wallet/rabby-action';
import type {
  BalanceChange,
  NFTItem,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import { getActionTypeText } from '@/ui/views/Approval/components/TypedDataActions/utils';
import { getTokenSymbol } from '@/ui/utils/token';
import { isSameAddress } from '@/ui/utils';
import {
  ActionCard,
  ActionRow,
  ActionSubCard,
  AddressChip,
  BalanceChangePanel,
  ChainRow,
  ProtocolSubCard,
  TokenChip,
  formatExpireTime,
  formatTokenAmount,
  resolveChainInfo,
} from './ActionPrimitives';

export interface TypedDataActionItem {
  data: ParsedTypedDataActionData;
  requireData: ActionRequireData;
}

export interface TypedDataActionCardsProps {
  actions: TypedDataActionItem[];
  balanceChange?: BalanceChange | null;
  rawJson: string;
  chainId: number;
}

const UNLIMITED_THRESHOLD = new BigNumber('1e15');
const FOREVER_EXPIRE_SECONDS = 365000 * 24 * 3600;

function isUnlimitedAmount(amount?: string | number | null): boolean {
  if (amount === undefined || amount === null || amount === '') return false;
  try {
    return new BigNumber(amount).gte(UNLIMITED_THRESHOLD);
  } catch {
    return false;
  }
}

function formatExpireDisplay(expireAt?: number | string | null): string {
  if (expireAt === undefined || expireAt === null || expireAt === '') {
    return '-';
  }
  const num = Number(expireAt);
  if (!Number.isFinite(num) || num <= 0) return '-';
  const nowSec = Math.floor(Date.now() / 1000);
  if (num - nowSec >= FOREVER_EXPIRE_SECONDS) {
    return 'Forever';
  }
  return formatExpireTime(num) ?? '-';
}

function formatTokenBalance(token?: TokenItem | null): string | undefined {
  if (!token) return undefined;
  if (token.raw_amount !== undefined && token.raw_amount !== null) {
    try {
      const val = new BigNumber(token.raw_amount || '0')
        .div(new BigNumber(10).pow(token.decimals || 0))
        .toFixed();
      return formatTokenAmount(val);
    } catch {
      return formatTokenAmount(token.amount);
    }
  }
  return formatTokenAmount(token.amount);
}

function extractRawMeta(rawJson: string): {
  primaryType?: string;
  verifyingContract?: string;
} {
  try {
    const parsed = JSON.parse(rawJson);
    return {
      primaryType:
        typeof parsed?.primaryType === 'string'
          ? parsed.primaryType
          : undefined,
      verifyingContract:
        typeof parsed?.domain?.verifyingContract === 'string'
          ? parsed.domain.verifyingContract
          : undefined,
    };
  } catch {
    return {};
  }
}

function resolveActionTitle(data: ParsedTypedDataActionData): string {
  if (data.permit) return 'Permit Token Approval';
  if (data.permit2) return 'Permit2 Token Approval';
  if (data.batchPermit2) return 'Batch Permit2 Token Approval';
  if (data.swapTokenOrder) return 'Swap Token Order';
  if (data.buyNFT) return 'Buy NFT';
  if (data.sellNFT) return 'Sell NFT';
  if (data.batchSellNFT) return 'Batch Sell NFT';
  if (data.signMultiSig) return 'Sign MultiSig';
  if (data.contractCall) return 'Contract Call';
  if (data.coboSafeCreate) return 'Create Cobo Safe';
  if (data.coboSafeModificationRole) return 'Modify Cobo Safe Rule';
  if (data.coboSafeModificationDelegatedAddress) {
    return 'Modify Cobo Safe Delegated Address';
  }
  if (data.coboSafeModificationTokenApproval) {
    return 'Modify Cobo Safe Token Approval';
  }
  if (data.createKey) return 'Create Key';
  if (data.verifyAddress) return 'Verify Address';
  if (data.common?.title) return data.common.title;
  return getActionTypeText(data) || 'Typed Data';
}

const NftChip: React.FC<{ nft: NFTItem }> = ({ nft }) => {
  const image = nft.content || nft.collection?.logo_url;
  const displayName =
    nft.name ||
    (nft.collection?.name
      ? `${nft.collection.name} #${nft.inner_id}`
      : `#${nft.inner_id}`);
  const collectionName = nft.collection?.name;

  return (
    <div className="inline-flex max-w-full items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4">
      {image && (
        <img
          src={image}
          alt={displayName}
          className="h-20 w-20 shrink-0 rounded-term-element object-cover"
        />
      )}
      <div className="flex min-w-0 flex-col text-right">
        <span className="truncate text-term-body-14 font-bold text-term-title-1">
          {displayName}
        </span>
        {collectionName && collectionName !== displayName && (
          <span className="truncate text-term-caption-1 font-normal text-term-text-foot">
            {collectionName}
          </span>
        )}
      </div>
    </div>
  );
};

const ProtocolValue: React.FC<{
  protocol?: { name?: string; logo_url?: string } | null;
}> = ({ protocol }) => {
  if (!protocol?.name) return <span className="text-term-text-foot">-</span>;
  return (
    <span className="inline-flex items-center gap-6">
      {protocol.logo_url && (
        <img
          src={protocol.logo_url}
          alt={protocol.name}
          className="h-16 w-16 shrink-0 rounded-full"
        />
      )}
      <span>{protocol.name}</span>
    </span>
  );
};

const CoboSafeBody: React.FC<{
  chainId: number | string;
  multisigId?: string;
  desc?: string;
}> = ({ chainId, multisigId, desc }) => (
  <>
    <ChainRow chainId={chainId} />
    <ActionRow
      label="Safe wallet"
      value={<AddressChip address={multisigId} />}
    />
    {desc && (
      <ActionRow
        label="Description"
        value={
          <span className="break-words text-term-body-14 font-normal text-term-text-body">
            {desc}
          </span>
        }
      />
    )}
  </>
);

const TypedDataActionBody: React.FC<{
  data: ParsedTypedDataActionData;
  requireData: ActionRequireData;
  chainId: number;
  rawMeta: { primaryType?: string; verifyingContract?: string };
}> = ({ data, requireData, chainId, rawMeta }) => {
  const effectiveChainId = data.chainId || chainId;

  if (data.permit) {
    const permit = data.permit;
    const req = (requireData || {}) as Partial<ApproveTokenRequireData>;
    const symbol = getTokenSymbol(permit.token);
    const balanceText = formatTokenBalance(req.token);

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <ActionRow
          label="Approve token"
          value={
            <TokenChip
              logo={permit.token.logo_url}
              symbol={symbol}
              amountText={formatTokenAmount(permit.token.amount)}
              isUnlimited={isUnlimitedAmount(permit.token.amount)}
            />
          }
        />
        {balanceText !== undefined && (
          <ActionSubCard>
            <ActionRow
              label="My balance"
              value={`${balanceText}${symbol ? ` ${symbol}` : ''}`}
            />
          </ActionSubCard>
        )}
        <ActionRow
          label="Signature expire time"
          value={formatExpireDisplay(permit.expire_at)}
        />
        <ActionRow
          label="Approve to"
          value={<AddressChip address={permit.spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger || req.isEOA)}
          extraRows={
            req.isEOA
              ? [
                  {
                    label: 'Address type',
                    value: (
                      <span className="text-term-red-default">EOA Address</span>
                    ),
                  },
                ]
              : undefined
          }
        />
      </>
    );
  }

  if (data.permit2) {
    const permit2 = data.permit2;
    const req = (requireData || {}) as Partial<ApproveTokenRequireData>;
    const symbol = getTokenSymbol(permit2.token);
    const balanceText = formatTokenBalance(req.token);

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <ActionRow
          label="Approve token"
          value={
            <TokenChip
              logo={permit2.token.logo_url}
              symbol={symbol}
              amountText={formatTokenAmount(permit2.token.amount)}
              isUnlimited={isUnlimitedAmount(permit2.token.amount)}
            />
          }
        />
        {balanceText !== undefined && (
          <ActionSubCard>
            <ActionRow
              label="My balance"
              value={`${balanceText}${symbol ? ` ${symbol}` : ''}`}
            />
          </ActionSubCard>
        )}
        <ActionRow
          label="Signature expire time"
          value={formatExpireDisplay(permit2.sig_expire_at)}
        />
        <ActionRow
          label="Allowance expire time"
          value={formatExpireDisplay(permit2.expire_at)}
        />
        <ActionRow
          label="Approve to"
          value={<AddressChip address={permit2.spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger || req.isEOA)}
          extraRows={
            req.isEOA
              ? [
                  {
                    label: 'Address type',
                    value: (
                      <span className="text-term-red-default">EOA Address</span>
                    ),
                  },
                ]
              : undefined
          }
        />
      </>
    );
  }

  if (data.batchPermit2) {
    const batch = data.batchPermit2;
    const req = (requireData || {}) as Partial<BatchApproveTokenRequireData>;
    const balanceMap = new Map<string, TokenItem>();
    (req.tokens || []).forEach((t) => {
      balanceMap.set(t.id, t);
    });

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <div className="flex flex-col gap-8">
          {(batch.token_list || []).map((token, idx) => {
            const symbol = getTokenSymbol(token);
            const matchedToken = balanceMap.get(token.id);
            const balanceText = formatTokenBalance(matchedToken);
            return (
              <div
                key={`${token.id}-${idx}`}
                className="flex flex-col gap-6"
              >
                <ActionRow
                  label={idx === 0 ? 'Approve tokens' : ''}
                  value={
                    <TokenChip
                      logo={token.logo_url}
                      symbol={symbol}
                      amountText={formatTokenAmount(token.amount)}
                      isUnlimited={isUnlimitedAmount(token.amount)}
                    />
                  }
                />
                {balanceText !== undefined && (
                  <ActionSubCard>
                    <ActionRow
                      label="My balance"
                      value={`${balanceText}${symbol ? ` ${symbol}` : ''}`}
                    />
                  </ActionSubCard>
                )}
              </div>
            );
          })}
        </div>
        <ActionRow
          label="Signature expire time"
          value={formatExpireDisplay(batch.sig_expire_at)}
        />
        {batch.expire_at !== undefined && batch.expire_at !== null && (
          <ActionRow
            label="Allowance expire time"
            value={formatExpireDisplay(batch.expire_at)}
          />
        )}
        <ActionRow
          label="Approve to"
          value={<AddressChip address={batch.spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger || req.isEOA)}
          extraRows={
            req.isEOA
              ? [
                  {
                    label: 'Address type',
                    value: (
                      <span className="text-term-red-default">EOA Address</span>
                    ),
                  },
                ]
              : undefined
          }
        />
      </>
    );
  }

  if (data.swapTokenOrder) {
    const swap = data.swapTokenOrder;
    const req = (requireData || {}) as Partial<SwapTokenOrderRequireData>;
    const sender = req.sender || data.sender;
    const isDifferentReceiver =
      Boolean(swap.receiver) &&
      (!sender || !isSameAddress(swap.receiver, sender));

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <ActionRow
          label="Pay token"
          value={
            <TokenChip
              logo={swap.payToken.logo_url}
              symbol={getTokenSymbol(swap.payToken)}
              amountText={formatTokenAmount(swap.payToken.amount)}
              tone="negative"
            />
          }
        />
        <ActionRow
          label="Receive token (min)"
          value={
            <TokenChip
              logo={swap.receiveToken.logo_url}
              symbol={getTokenSymbol(swap.receiveToken)}
              amountText={formatTokenAmount(swap.receiveToken.amount)}
              tone="positive"
            />
          }
        />
        {swap.receiver && (
          <ActionRow
            label="Receiver"
            value={
              <span className="inline-flex items-center gap-6">
                <AddressChip address={swap.receiver} />
                {isDifferentReceiver && (
                  <span className="text-term-caption-1 font-medium text-term-orange-default">
                    Not sender
                  </span>
                )}
              </span>
            }
          />
        )}
        {swap.expireAt != null && (
          <ActionRow
            label="Expire time"
            value={formatExpireDisplay(swap.expireAt)}
          />
        )}
        {req.id && (
          <ActionRow
            label="List on"
            value={<AddressChip address={req.id} />}
          />
        )}
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.buyNFT) {
    const buy = data.buyNFT;
    const req = (requireData || {}) as Partial<ContractRequireData>;
    const isDifferentReceiver =
      Boolean(buy.receiver) &&
      (!data.sender || !isSameAddress(buy.receiver, data.sender));

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <ActionRow
          label="Pay token"
          value={
            <TokenChip
              logo={buy.pay_token.logo_url}
              symbol={getTokenSymbol(buy.pay_token)}
              amountText={formatTokenAmount(buy.pay_token.amount)}
              tone="negative"
            />
          }
        />
        <ActionRow
          label="Receive NFT"
          value={<NftChip nft={buy.receive_nft} />}
        />
        <ActionRow
          label="Expire time"
          value={formatExpireDisplay(buy.expire_at)}
        />
        {isDifferentReceiver && (
          <ActionRow
            label="Receiver"
            value={<AddressChip address={buy.receiver} />}
          />
        )}
        {req.id && (
          <ActionRow
            label="Marketplace"
            value={<AddressChip address={req.id} />}
          />
        )}
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.sellNFT) {
    const sell = data.sellNFT;
    const req = (requireData || {}) as Partial<ContractRequireData>;
    const isDifferentReceiver =
      Boolean(sell.receiver) &&
      (!data.sender || !isSameAddress(sell.receiver, data.sender));

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <ActionRow
          label="List NFT"
          value={<NftChip nft={sell.pay_nft} />}
        />
        <ActionRow
          label="Receive token"
          value={
            <TokenChip
              logo={sell.receive_token.logo_url}
              symbol={getTokenSymbol(sell.receive_token)}
              amountText={formatTokenAmount(sell.receive_token.amount)}
              tone="positive"
            />
          }
        />
        <ActionRow
          label="Expire time"
          value={formatExpireDisplay(sell.expire_at)}
        />
        {sell.takers && sell.takers.length > 0 && (
          <ActionRow
            label="Specific buyer"
            value={<AddressChip address={sell.takers[0]} />}
          />
        )}
        {isDifferentReceiver && (
          <ActionRow
            label="Receiver"
            value={<AddressChip address={sell.receiver} />}
          />
        )}
        {req.id && (
          <ActionRow
            label="Marketplace"
            value={<AddressChip address={req.id} />}
          />
        )}
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.batchSellNFT) {
    const batchSell = data.batchSellNFT;
    const req = (requireData || {}) as Partial<ContractRequireData>;
    const isDifferentReceiver =
      Boolean(batchSell.receiver) &&
      (!data.sender || !isSameAddress(batchSell.receiver, data.sender));

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <div className="flex flex-col gap-6">
          <span className="text-term-body-14 text-term-text-foot">
            List NFTs ({batchSell.pay_nft_list?.length ?? 0})
          </span>
          <div className="flex flex-col items-end gap-6">
            {(batchSell.pay_nft_list || []).map((nft) => (
              <NftChip key={`${nft.contract_id}-${nft.id}`} nft={nft} />
            ))}
          </div>
        </div>
        <ActionRow
          label="Receive token"
          value={
            <TokenChip
              logo={batchSell.receive_token.logo_url}
              symbol={getTokenSymbol(batchSell.receive_token)}
              amountText={formatTokenAmount(batchSell.receive_token.amount)}
              tone="positive"
            />
          }
        />
        <ActionRow
          label="Expire time"
          value={formatExpireDisplay(batchSell.expire_at)}
        />
        {batchSell.takers && batchSell.takers.length > 0 && (
          <ActionRow
            label="Specific buyer"
            value={<AddressChip address={batchSell.takers[0]} />}
          />
        )}
        {isDifferentReceiver && (
          <ActionRow
            label="Receiver"
            value={<AddressChip address={batchSell.receiver} />}
          />
        )}
        {req.id && (
          <ActionRow
            label="Marketplace"
            value={<AddressChip address={req.id} />}
          />
        )}
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.signMultiSig) {
    const multiSig = data.signMultiSig;
    const req = (requireData || {}) as Partial<MultiSigRequireData>;
    const chainInfo = resolveChainInfo(effectiveChainId);
    const contractMap = req.contract || {};
    const matchedContract = chainInfo?.serverId
      ? contractMap[chainInfo.serverId]
      : Object.values(contractMap).find((c) => Boolean(c?.multisig));
    const multisigMeta = matchedContract?.multisig;

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <ActionRow
          label="Safe address"
          value={<AddressChip address={multiSig.multisig_id} />}
        />
        {multisigMeta?.name && (
          <ActionSubCard>
            <ActionRow
              label="Label"
              value={
                <span className="inline-flex items-center gap-6">
                  {multisigMeta.logo_url && (
                    <img
                      src={multisigMeta.logo_url}
                      alt={multisigMeta.name}
                      className="h-16 w-16 shrink-0 rounded-full"
                    />
                  )}
                  <span>{multisigMeta.name}</span>
                </span>
              }
            />
          </ActionSubCard>
        )}
        {rawMeta.primaryType && (
          <ActionRow label="Operation" value={rawMeta.primaryType} />
        )}
      </>
    );
  }

  if (data.contractCall) {
    const req = (requireData || {}) as Partial<ContractRequireData>;
    const contractAddr =
      req.id || data.contractId || rawMeta.verifyingContract;

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        {contractAddr && (
          <ActionRow
            label="Interact contract"
            value={<AddressChip address={contractAddr} />}
          />
        )}
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
        <ActionRow
          label="Operation"
          value={rawMeta.primaryType || '-'}
        />
      </>
    );
  }

  if (data.coboSafeCreate) {
    return (
      <CoboSafeBody
        chainId={effectiveChainId}
        multisigId={data.coboSafeCreate.multisig_id}
        desc={data.coboSafeCreate.desc}
      />
    );
  }

  if (data.coboSafeModificationRole) {
    return (
      <CoboSafeBody
        chainId={effectiveChainId}
        multisigId={data.coboSafeModificationRole.multisig_id}
        desc={data.coboSafeModificationRole.desc}
      />
    );
  }

  if (data.coboSafeModificationDelegatedAddress) {
    return (
      <CoboSafeBody
        chainId={effectiveChainId}
        multisigId={data.coboSafeModificationDelegatedAddress.multisig_id}
        desc={data.coboSafeModificationDelegatedAddress.desc}
      />
    );
  }

  if (data.coboSafeModificationTokenApproval) {
    return (
      <CoboSafeBody
        chainId={effectiveChainId}
        multisigId={data.coboSafeModificationTokenApproval.multisig_id}
        desc={data.coboSafeModificationTokenApproval.desc}
      />
    );
  }

  if (data.createKey) {
    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <ActionRow
          label="Interact dApp"
          value={<ProtocolValue protocol={data.createKey.protocol} />}
        />
        <ActionRow
          label="Description"
          value={
            <span className="break-words text-term-body-14 font-normal text-term-text-body">
              {data.createKey.desc}
            </span>
          }
        />
      </>
    );
  }

  if (data.verifyAddress) {
    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        <ActionRow
          label="Interact dApp"
          value={<ProtocolValue protocol={data.verifyAddress.protocol} />}
        />
        <ActionRow
          label="Description"
          value={
            <span className="break-words text-term-body-14 font-normal text-term-text-body">
              {data.verifyAddress.desc}
            </span>
          }
        />
      </>
    );
  }

  if (data.common) {
    const common = data.common;
    const req = (requireData || {}) as Partial<ContractRequireData>;
    const hasDifferentReceiver = Boolean(
      common.receiver &&
        (!common.from || !isSameAddress(common.receiver, common.from))
    );

    return (
      <>
        <ChainRow chainId={effectiveChainId} />
        {req.id && (
          <ActionRow
            label="Interact contract"
            value={<AddressChip address={req.id} />}
          />
        )}
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
        {common.desc && (
          <ActionRow
            label="Description"
            value={
              <span className="break-words text-term-body-14 font-normal text-term-text-body">
                {common.desc}
              </span>
            }
          />
        )}
        {hasDifferentReceiver && common.receiver && (
          <ActionRow
            label="Receiver"
            value={<AddressChip address={common.receiver} />}
          />
        )}
        {common.is_involving_privacy && (
          <ActionRow
            label="Privacy"
            value={
              <span className="text-term-orange-default">
                Involves privacy data
              </span>
            }
          />
        )}
      </>
    );
  }

  const fallbackContract = data.contractId || rawMeta.verifyingContract;

  return (
    <>
      <ChainRow chainId={effectiveChainId} />
      {rawMeta.primaryType && (
        <ActionRow label="Primary type" value={rawMeta.primaryType} />
      )}
      {fallbackContract && (
        <ActionRow
          label="Contract"
          value={<AddressChip address={fallbackContract} />}
        />
      )}
      {data.brand?.name && (
        <ActionRow
          label="Protocol"
          value={
            <span className="inline-flex items-center gap-6">
              {data.brand.logo_url && (
                <img
                  src={data.brand.logo_url}
                  alt={data.brand.name}
                  className="h-16 w-16 shrink-0 rounded-full"
                />
              )}
              <span>{data.brand.name}</span>
            </span>
          }
        />
      )}
      <p className="text-term-caption-2 font-normal text-term-text-foot">
        Review the raw typed data payload before signing.
      </p>
    </>
  );
};

export const TypedDataActionCards: React.FC<TypedDataActionCardsProps> = ({
  actions,
  balanceChange,
  rawJson,
  chainId,
}) => {
  const rawMeta = useMemo(() => extractRawMeta(rawJson), [rawJson]);

  return (
    <div className="flex flex-col gap-12">
      <BalanceChangePanel balanceChange={balanceChange} />
      {actions.map((item, idx) => (
        <ActionCard
          key={`${item.data.actionType || 'typed-data'}-${idx}`}
          title={resolveActionTitle(item.data)}
          rawContent={rawJson}
        >
          <TypedDataActionBody
            data={item.data}
            requireData={item.requireData}
            chainId={chainId}
            rawMeta={rawMeta}
          />
        </ActionCard>
      ))}
    </div>
  );
};

export default TypedDataActionCards;
