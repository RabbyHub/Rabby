import React from 'react';
import BigNumber from 'bignumber.js';
import type {
  ActionRequireData,
  AddLiquidityRequireData,
  ApproveNFTRequireData,
  ApproveTokenRequireData,
  AssetOrderRequireData,
  BatchRevokePermit2RequireData,
  CancelTxRequireData,
  ContractCallRequireData,
  ContractRequireData,
  ParsedTransactionActionData,
  PushMultiSigRequireData,
  RevokeNFTRequireData,
  RevokeTokenApproveRequireData,
  SendNFTRequireData,
  SendRequireData,
  SwapRequireData,
  TransferOwnerRequireData,
  WrapTokenRequireData,
} from '@rabby-wallet/rabby-action';
import type {
  BalanceChange,
  NFTCollection,
  NFTItem,
  RevokeTokenApproveAction,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import i18n from '@/i18n';
import { getActionTypeText } from '@/ui/views/Approval/components/Actions/utils';
import { formatAmount } from '@/ui/utils/number';
import { TxSummary } from '../TxSummary';
import {
  ActionCard,
  ActionRow,
  AddressChip,
  BalanceChangePanel,
  ChainRow,
  formatExpireTime,
  ProtocolSubCard,
  resolveChainInfo,
  TokenChip,
  UnrecognizedNote,
} from './ActionPrimitives';
import { DETAILS_KEY } from './labels';

export interface TxActionItem {
  data: ParsedTransactionActionData;
  requireData: ActionRequireData;
}

export interface TxActionCardsProps {
  actions: TxActionItem[];
  balanceChange?: BalanceChange | null;
  rawJson: string;
  chainId: number;
}

function sameAddress(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
}

function getSymbol(token?: TokenItem | null): string {
  if (!token) return '';
  return token.display_symbol || token.optimized_symbol || token.symbol || '';
}

function isUnlimitedToken(token?: TokenItem | null): boolean {
  if (!token) return false;
  if (token.is_infinity) return true;
  if (token.raw_amount && token.decimals !== undefined) {
    const val = new BigNumber(token.raw_amount).div(
      new BigNumber(10).pow(token.decimals)
    );
    if (val.gte(1e12)) return true;
  }
  return typeof token.amount === 'number' && token.amount >= 1e12;
}

function formatTokenValue(token?: TokenItem | null, overrideAmount?: number) {
  if (!token) return '0';
  if (overrideAmount !== undefined && Number.isFinite(overrideAmount)) {
    return formatAmount(overrideAmount);
  }
  if (token.raw_amount && token.decimals !== undefined) {
    const val = new BigNumber(token.raw_amount).div(
      new BigNumber(10).pow(token.decimals)
    );
    if (val.isFinite()) {
      return formatAmount(val.toFixed());
    }
  }
  return formatAmount(token.amount ?? 0);
}

function formatBalanceFromToken(token?: TokenItem | null): string | null {
  if (!token) return null;
  if (token.raw_amount_hex_str && token.decimals !== undefined) {
    const val = new BigNumber(token.raw_amount_hex_str).div(
      new BigNumber(10).pow(token.decimals)
    );
    if (val.isFinite()) {
      return `${formatAmount(val.toFixed())} ${getSymbol(token)}`.trim();
    }
  }
  if (typeof token.amount === 'number' && Number.isFinite(token.amount)) {
    return `${formatAmount(token.amount)} ${getSymbol(token)}`.trim();
  }
  return null;
}

function formatNativeAmount(rawAmount?: string | null): string | null {
  if (!rawAmount) return null;
  const bn = new BigNumber(rawAmount);
  if (!bn.isFinite() || bn.lte(0)) return null;
  return formatAmount(bn.div(1e18).toFixed());
}

const NftChip: React.FC<{ nft?: NFTItem | null }> = ({ nft }) => {
  if (!nft) return <span className="text-term-text-foot">-</span>;
  const label =
    nft.name ||
    (nft.collection_name
      ? `${nft.collection_name} #${nft.inner_id}`
      : nft.inner_id
      ? `NFT #${nft.inner_id}`
      : 'NFT');
  const amountPrefix = nft.amount && nft.amount > 1 ? `${nft.amount} × ` : '';
  return (
    <span className="inline-flex max-w-full items-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4 text-term-body-14 font-bold text-term-title-1">
      {nft.thumbnail_url && (
        <img
          src={nft.thumbnail_url}
          alt={label}
          className="h-16 w-16 shrink-0 rounded-[4px] object-cover"
        />
      )}
      <span className="truncate">{`${amountPrefix}${label}`}</span>
    </span>
  );
};

const CollectionChip: React.FC<{ collection?: NFTCollection | null }> = ({
  collection,
}) => {
  if (!collection) return <span className="text-term-text-foot">-</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4 text-term-body-14 font-bold text-term-title-1">
      <span className="truncate">{collection.name || collection.id}</span>
    </span>
  );
};

const ReceiverRow: React.FC<{
  receiver?: string | null;
  sender?: string | null;
  label?: string;
}> = ({ receiver, sender, label }) => {
  if (!receiver) return null;
  if (sender && sameAddress(receiver, sender)) return null;
  return (
    <ActionRow
      label="Receiver"
      value={<AddressChip address={receiver} label={label} />}
    />
  );
};

const ContractProtocolCard: React.FC<{
  id?: string;
  protocol?: { name?: string; logo_url?: string } | null;
  hasInteraction?: boolean;
  bornAt?: number | null;
  rank?: number | null;
  isDanger?: boolean | null;
  extraRows?: Array<{ label: string; value: React.ReactNode }>;
}> = ({ id, protocol, hasInteraction, bornAt, rank, isDanger, extraRows }) => {
  const rows: Array<{ label: string; value: React.ReactNode }> = [];
  if (id) {
    rows.push({
      label: 'Contract',
      value: <AddressChip address={id} />,
    });
  }
  if (extraRows) {
    rows.push(...extraRows);
  }
  return (
    <ProtocolSubCard
      protocol={protocol}
      interacted={hasInteraction}
      bornAt={bornAt}
      rank={rank}
      isDanger={Boolean(isDanger)}
      extraRows={rows.length > 0 ? rows : undefined}
    />
  );
};

function renderTxActionBody(
  data: ParsedTransactionActionData,
  requireData: ActionRequireData,
  chainId: number
): React.ReactNode {
  // 1. Swap / Bridge / Wrap / Liquidity / Order actions
  if (data.swap) {
    const req = (requireData || {}) as Partial<SwapRequireData>;
    const {
      payToken,
      receiveToken,
      minReceive,
      slippageTolerance,
      receiver,
    } = data.swap;
    const minReceiveAmount =
      minReceive?.amount ?? receiveToken?.min_amount ?? receiveToken?.amount;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Pay"
          value={
            <TokenChip
              logo={payToken.logo_url}
              symbol={getSymbol(payToken)}
              amountText={formatTokenValue(payToken)}
              tone="negative"
            />
          }
        />
        <ActionRow
          label="Receive"
          value={
            <TokenChip
              logo={receiveToken.logo_url}
              symbol={getSymbol(receiveToken)}
              amountText={formatTokenValue(receiveToken)}
              tone="positive"
            />
          }
        />
        {minReceiveAmount !== undefined && (
          <ActionRow
            label="Min receive"
            value={
              <TokenChip
                logo={(minReceive || receiveToken).logo_url}
                symbol={getSymbol(minReceive || receiveToken)}
                amountText={formatAmount(minReceiveAmount)}
              />
            }
          />
        )}
        {slippageTolerance != null && Number.isFinite(slippageTolerance) && (
          <ActionRow
            label="Slippage tolerance"
            value={`${(slippageTolerance * 100).toFixed(2)}%`}
          />
        )}
        <ReceiverRow receiver={receiver} sender={req.sender} />
        <ContractProtocolCard
          id={req.id}
          protocol={req.protocol}
          hasInteraction={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.multiSwap) {
    const req = (requireData || {}) as Partial<SwapRequireData>;
    const { payTokenList, receiveTokenList, receiver } = data.multiSwap;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Pay"
          value={
            <div className="flex flex-col items-end gap-6">
              {payTokenList.map((token, i) => (
                <TokenChip
                  key={`${token.id}-${i}`}
                  logo={token.logo_url}
                  symbol={getSymbol(token)}
                  amountText={formatTokenValue(token)}
                  tone="negative"
                />
              ))}
            </div>
          }
        />
        <ActionRow
          label="Min receive"
          value={
            <div className="flex flex-col items-end gap-6">
              {receiveTokenList.map((token, i) => (
                <TokenChip
                  key={`${token.id}-${i}`}
                  logo={token.logo_url}
                  symbol={getSymbol(token)}
                  amountText={formatAmount(token.min_amount ?? token.amount)}
                  tone="positive"
                />
              ))}
            </div>
          }
        />
        <ReceiverRow receiver={receiver} sender={req.sender} />
        <ContractProtocolCard
          id={req.id}
          protocol={req.protocol}
          hasInteraction={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.swapLimitPay) {
    const req = (requireData || {}) as Partial<SwapRequireData>;
    const { payToken, receiveToken, receiver } = data.swapLimitPay;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Max pay"
          value={
            <TokenChip
              logo={payToken.logo_url}
              symbol={getSymbol(payToken)}
              amountText={formatAmount(payToken.max_amount ?? payToken.amount)}
              tone="negative"
            />
          }
        />
        <ActionRow
          label="Receive"
          value={
            <TokenChip
              logo={receiveToken.logo_url}
              symbol={getSymbol(receiveToken)}
              amountText={formatTokenValue(receiveToken)}
              tone="positive"
            />
          }
        />
        <ReceiverRow receiver={receiver} sender={req.sender} />
        <ContractProtocolCard
          id={req.id}
          protocol={req.protocol}
          hasInteraction={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.crossSwapToken || data.crossToken) {
    const action = (data.crossSwapToken || data.crossToken)!;
    const req = (requireData || {}) as Partial<SwapRequireData>;
    const destChain = resolveChainInfo(action.receiveToken.chain);
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Send"
          value={
            <TokenChip
              logo={action.payToken.logo_url}
              symbol={getSymbol(action.payToken)}
              amountText={formatTokenValue(action.payToken)}
              tone="negative"
            />
          }
        />
        <ActionRow
          label="Min receive"
          value={
            <TokenChip
              logo={action.receiveToken.logo_url}
              symbol={getSymbol(action.receiveToken)}
              amountText={formatAmount(
                action.receiveToken.min_amount ?? action.receiveToken.amount
              )}
              tone="positive"
            />
          }
        />
        {destChain && (
          <ActionRow
            label="Receive chain"
            value={
              <span className="inline-flex items-center gap-6">
                {destChain.logo && (
                  <img
                    src={destChain.logo}
                    alt={destChain.name}
                    className="h-16 w-16 shrink-0 rounded-full"
                  />
                )}
                <span>{destChain.name}</span>
              </span>
            }
          />
        )}
        <ReceiverRow receiver={action.receiver} sender={req.sender} />
        <ContractProtocolCard
          id={req.id}
          protocol={req.protocol}
          hasInteraction={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.wrapToken || data.unWrapToken) {
    const action = (data.wrapToken || data.unWrapToken)!;
    const req = (requireData || {}) as Partial<WrapTokenRequireData>;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Pay"
          value={
            <TokenChip
              logo={action.payToken.logo_url}
              symbol={getSymbol(action.payToken)}
              amountText={formatTokenValue(action.payToken)}
              tone="negative"
            />
          }
        />
        <ActionRow
          label="Receive"
          value={
            <TokenChip
              logo={action.receiveToken.logo_url}
              symbol={getSymbol(action.receiveToken)}
              amountText={formatAmount(
                action.receiveToken.min_amount ?? action.receiveToken.amount
              )}
              tone="positive"
            />
          }
        />
        <ReceiverRow receiver={action.receiver} sender={req.sender} />
        <ContractProtocolCard
          id={req.id}
          protocol={req.protocol}
          hasInteraction={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  if (data.addLiquidity) {
    const req = (requireData || {}) as Partial<AddLiquidityRequireData>;
    const { token0, token1, receiver } = data.addLiquidity;
    const extraRows: Array<{ label: string; value: React.ReactNode }> = [];
    if (req.poolRate) {
      extraRows.push({ label: 'Pool rate', value: req.poolRate });
    }
    if (req.marketRate) {
      extraRows.push({ label: 'Market rate', value: req.marketRate });
    }
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Token 0"
          value={
            <TokenChip
              logo={token0.logo_url}
              symbol={getSymbol(token0)}
              amountText={formatTokenValue(token0)}
            />
          }
        />
        <ActionRow
          label="Token 1"
          value={
            <TokenChip
              logo={token1.logo_url}
              symbol={getSymbol(token1)}
              amountText={formatTokenValue(token1)}
            />
          }
        />
        <ReceiverRow receiver={receiver || req.receiver} sender={req.sender} />
        <ContractProtocolCard
          id={req.id}
          protocol={req.protocol}
          hasInteraction={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          extraRows={extraRows}
        />
      </>
    );
  }

  if (data.assetOrder) {
    const req = (requireData || {}) as Partial<AssetOrderRequireData>;
    const {
      payTokenList,
      payNFTList,
      receiveTokenList,
      receiveNFTList,
      receiver,
      expireAt,
    } = data.assetOrder;
    const expireLabel = expireAt
      ? formatExpireTime(Number(expireAt))
      : undefined;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Pay"
          value={
            payTokenList.length === 0 && payNFTList.length === 0 ? (
              <span className="text-term-text-foot">-</span>
            ) : (
              <div className="flex flex-col items-end gap-6">
                {payTokenList.map((token, i) => (
                  <TokenChip
                    key={`${token.id}-${i}`}
                    logo={token.logo_url}
                    symbol={getSymbol(token)}
                    amountText={formatTokenValue(token)}
                    tone="negative"
                  />
                ))}
                {payNFTList.map((nft, i) => (
                  <NftChip key={`${nft.id}-${i}`} nft={nft} />
                ))}
              </div>
            )
          }
        />
        <ActionRow
          label="Receive"
          value={
            receiveTokenList.length === 0 && receiveNFTList.length === 0 ? (
              <span className="text-term-text-foot">-</span>
            ) : (
              <div className="flex flex-col items-end gap-6">
                {receiveTokenList.map((token, i) => (
                  <TokenChip
                    key={`${token.id}-${i}`}
                    logo={token.logo_url}
                    symbol={getSymbol(token)}
                    amountText={formatTokenValue(token)}
                    tone="positive"
                  />
                ))}
                {receiveNFTList.map((nft, i) => (
                  <NftChip key={`${nft.id}-${i}`} nft={nft} />
                ))}
              </div>
            )
          }
        />
        {expireLabel && <ActionRow label="Expires in" value={expireLabel} />}
        <ReceiverRow receiver={receiver} sender={req.sender} />
        <ContractProtocolCard
          id={req.id}
          protocol={req.protocol}
          hasInteraction={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
        />
      </>
    );
  }

  // 2. Send / Cancel / Deploy / TransferOwner actions
  if (data.send) {
    const req = (requireData || {}) as Partial<SendRequireData>;
    const recipientLabel = req.cex?.name || req.name || undefined;
    const extraRows: Array<{ label: string; value: React.ReactNode }> = [];
    if (req.cex?.name) {
      extraRows.push({ label: 'Exchange', value: req.cex.name });
    }
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Send"
          value={
            <TokenChip
              logo={data.send.token.logo_url}
              symbol={getSymbol(data.send.token)}
              amountText={formatTokenValue(data.send.token)}
              tone="negative"
            />
          }
        />
        <ActionRow
          label="Recipient"
          value={<AddressChip address={data.send.to} label={recipientLabel} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasTransfer}
          bornAt={req.eoa?.bornAt ?? req.cex?.bornAt}
          extraRows={extraRows.length > 0 ? extraRows : undefined}
        />
      </>
    );
  }

  if (data.sendNFT) {
    const req = (requireData || {}) as Partial<SendNFTRequireData>;
    const recipientLabel = req.cex?.name || req.name || undefined;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Send NFT"
          value={<NftChip nft={data.sendNFT.nft} />}
        />
        <ActionRow
          label="Recipient"
          value={
            <AddressChip address={data.sendNFT.to} label={recipientLabel} />
          }
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasTransfer}
          bornAt={req.eoa?.bornAt ?? req.cex?.bornAt}
        />
      </>
    );
  }

  if (data.cancelTx) {
    const req = (requireData || {}) as Partial<CancelTxRequireData>;
    const pendingCount = req.pendingTxs?.length ?? 0;
    return (
      <>
        <ChainRow chainId={chainId} />
        {data.cancelTx.nonce && (
          <ActionRow label="Nonce" value={data.cancelTx.nonce} />
        )}
        <ActionRow
          label="Pending transaction"
          value={
            pendingCount > 0
              ? pendingCount
              : i18n.t(`${DETAILS_KEY}.selfCancel`)
          }
        />
      </>
    );
  }

  if (data.deployContract) {
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Description"
          value={i18n.t('page.signTx.deployContract.description')}
        />
      </>
    );
  }

  if (data.transferOwner) {
    const req = (requireData || {}) as Partial<TransferOwnerRequireData>;
    const receiverInfo = req.receiver;
    return (
      <>
        <ChainRow chainId={chainId} />
        {data.transferOwner.description && (
          <ActionRow
            label="Description"
            value={
              <span className="break-words text-term-text-body">
                {data.transferOwner.description}
              </span>
            }
          />
        )}
        <ActionRow
          label="From"
          value={<AddressChip address={data.transferOwner.from} />}
        />
        <ActionRow
          label="New owner"
          value={
            <AddressChip
              address={data.transferOwner.to}
              label={receiverInfo?.name || undefined}
            />
          }
        />
        {receiverInfo && (
          <ProtocolSubCard
            interacted={receiverInfo.hasTransfer}
            bornAt={receiverInfo.eoa?.bornAt ?? receiverInfo.cex?.bornAt}
            rank={receiverInfo.rank}
          />
        )}
      </>
    );
  }

  // 3. Approve / Revoke actions
  if (data.approveToken) {
    const req = (requireData || {}) as Partial<ApproveTokenRequireData>;
    const { token, spender } = data.approveToken;
    const unlimited = isUnlimitedToken(token);
    const myBalance = formatBalanceFromToken(req.token);
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Approve token"
          value={
            <TokenChip
              logo={token.logo_url}
              symbol={getSymbol(token)}
              amountText={formatTokenValue(token)}
              isUnlimited={unlimited}
              tone={unlimited ? 'negative' : 'default'}
            />
          }
        />
        {myBalance && <ActionRow label="My balance" value={myBalance} />}
        <ActionRow
          label="Approve to"
          value={<AddressChip address={spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger)}
        />
      </>
    );
  }

  if (data.revokeToken) {
    const req = (requireData || {}) as Partial<RevokeTokenApproveRequireData>;
    const { token, spender } = data.revokeToken;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Revoke token"
          value={<TokenChip logo={token.logo_url} symbol={getSymbol(token)} />}
        />
        <ActionRow
          label="Revoke from"
          value={<AddressChip address={spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger)}
        />
      </>
    );
  }

  if (data.revokePermit2) {
    const req = (requireData || {}) as Partial<RevokeTokenApproveRequireData>;
    const { token, spender } = data.revokePermit2;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Revoke token"
          value={<TokenChip logo={token.logo_url} symbol={getSymbol(token)} />}
        />
        <ActionRow
          label="Revoke from"
          value={<AddressChip address={spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger)}
        />
      </>
    );
  }

  if (data.permit2BatchRevokeToken) {
    const reqMap = (requireData ||
      {}) as Partial<BatchRevokePermit2RequireData>;
    const grouped: Record<string, RevokeTokenApproveAction['token'][]> = {};
    for (const item of data.permit2BatchRevokeToken.revoke_list || []) {
      if (!grouped[item.spender]) {
        grouped[item.spender] = [];
      }
      grouped[item.spender].push(item.token);
    }
    const spenders = Object.keys(grouped);
    return (
      <>
        <ChainRow chainId={chainId} />
        {spenders.map((spender) => {
          const spenderReq = reqMap[spender];
          return (
            <div key={spender} className="flex flex-col gap-8">
              <ActionRow
                label="Revoke tokens"
                value={
                  <div className="flex flex-col items-end gap-6">
                    {grouped[spender].map((token, i) => (
                      <TokenChip
                        key={`${token.id}-${i}`}
                        logo={token.logo_url}
                        symbol={getSymbol(token)}
                      />
                    ))}
                  </div>
                }
              />
              <ActionRow
                label="Revoke from"
                value={<AddressChip address={spender} />}
              />
              {spenderReq && (
                <ProtocolSubCard
                  protocol={spenderReq.protocol}
                  interacted={spenderReq.hasInteraction}
                  bornAt={spenderReq.bornAt}
                  rank={spenderReq.rank}
                  isDanger={Boolean(spenderReq.isDanger)}
                />
              )}
            </div>
          );
        })}
      </>
    );
  }

  if (data.approveNFT) {
    const req = (requireData || {}) as Partial<ApproveNFTRequireData>;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Approve NFT"
          value={<NftChip nft={data.approveNFT.nft} />}
        />
        {req.tokenBalance && (
          <ActionRow label="My balance" value={req.tokenBalance} />
        )}
        <ActionRow
          label="Approve to"
          value={<AddressChip address={data.approveNFT.spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger)}
        />
      </>
    );
  }

  if (data.revokeNFT) {
    const req = (requireData || {}) as Partial<RevokeNFTRequireData>;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Revoke NFT"
          value={<NftChip nft={data.revokeNFT.nft} />}
        />
        <ActionRow
          label="Revoke from"
          value={<AddressChip address={data.revokeNFT.spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger)}
        />
      </>
    );
  }

  if (data.approveNFTCollection) {
    const req = (requireData || {}) as Partial<RevokeNFTRequireData>;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Approve collection"
          value={
            <CollectionChip collection={data.approveNFTCollection.collection} />
          }
        />
        {req.tokenBalance && (
          <ActionRow label="My balance" value={req.tokenBalance} />
        )}
        <ActionRow
          label="Approve to"
          value={<AddressChip address={data.approveNFTCollection.spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger)}
        />
      </>
    );
  }

  if (data.revokeNFTCollection) {
    const req = (requireData || {}) as Partial<RevokeNFTRequireData>;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Revoke collection"
          value={
            <CollectionChip collection={data.revokeNFTCollection.collection} />
          }
        />
        <ActionRow
          label="Revoke from"
          value={<AddressChip address={data.revokeNFTCollection.spender} />}
        />
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger)}
        />
      </>
    );
  }

  // 4. ContractCall / PushMultiSig / Common / Fallback
  if (data.pushMultiSig) {
    const req = (requireData || {}) as Partial<PushMultiSigRequireData>;
    const chain = resolveChainInfo(chainId);
    const multiSigInfo = chain?.serverId
      ? req.contract?.[chain.serverId]?.multisig
      : undefined;
    return (
      <>
        <ChainRow chainId={chainId} />
        <ActionRow
          label="Multisig address"
          value={<AddressChip address={data.pushMultiSig.multisig_id} />}
        />
        {multiSigInfo && (
          <ProtocolSubCard
            protocol={{
              name: multiSigInfo.name,
              logo_url: multiSigInfo.logo_url,
            }}
          />
        )}
      </>
    );
  }

  if (data.common) {
    const req = (requireData || {}) as Partial<
      ContractCallRequireData & ContractRequireData
    >;
    const nativePay = formatNativeAmount(req.payNativeTokenAmount);
    return (
      <>
        <ChainRow chainId={chainId} />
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
          isDanger={Boolean(req.isDanger)}
        />
        {data.common.desc && (
          <ActionRow
            label="Description"
            value={
              <span className="break-words text-term-text-body">
                {data.common.desc}
              </span>
            }
          />
        )}
        {nativePay && (
          <ActionRow
            label="Pay native token"
            value={`${nativePay} ${req.nativeTokenSymbol || ''}`.trim()}
          />
        )}
        <ReceiverRow
          receiver={data.common.receiver}
          sender={data.common.from}
        />
      </>
    );
  }

  if (data.contractCall) {
    const req = (requireData || {}) as Partial<ContractCallRequireData>;
    const nativePay = formatNativeAmount(req.payNativeTokenAmount);
    return (
      <>
        <ChainRow chainId={chainId} />
        {req.id && (
          <ActionRow
            label="Interact contract"
            value={<AddressChip address={req.id} />}
          />
        )}
        {req.call?.func && (
          <ActionRow
            label="Operation"
            value={
              <span className="font-mono text-term-caption-1 text-term-title-1">
                {req.call.func}
              </span>
            }
          />
        )}
        {nativePay && (
          <ActionRow
            label="Pay native token"
            value={`${nativePay} ${req.nativeTokenSymbol || ''}`.trim()}
          />
        )}
        <ProtocolSubCard
          protocol={req.protocol}
          interacted={req.hasInteraction}
          bornAt={req.bornAt}
          rank={req.rank}
          isDanger={Boolean(req.isDanger)}
        />
      </>
    );
  }

  // Fallback
  return (
    <>
      <ChainRow chainId={chainId} />
      <UnrecognizedNote />
    </>
  );
}

export const TxActionCards: React.FC<TxActionCardsProps> = ({
  actions,
  balanceChange,
  rawJson,
  chainId,
}) => {
  const unknownTitle = i18n.t('page.signTx.contractCall.title');
  return (
    <div className="flex flex-col gap-12">
      <BalanceChangePanel balanceChange={balanceChange} />
      {actions.length === 0 ? (
        <ActionCard title={unknownTitle} rawContent={rawJson}>
          <ChainRow chainId={chainId} />
          <TxSummary
            tx={JSON.parse(rawJson)}
            symbol={resolveChainInfo(chainId)?.nativeTokenSymbol}
          />
          <UnrecognizedNote />
        </ActionCard>
      ) : (
        actions.map((item, idx) => {
          const title = getActionTypeText(item.data) || unknownTitle;
          return (
            <ActionCard
              key={`${title}-${idx}`}
              title={title}
              rawContent={rawJson}
            >
              {renderTxActionBody(item.data, item.requireData, chainId)}
            </ActionCard>
          );
        })
      )}
    </div>
  );
};
