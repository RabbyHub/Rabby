import type PQueue from 'p-queue';
import type { Spender } from '@rabby-wallet/rabby-api/dist/types';
import IconUnknownNFT from 'ui/assets/unknown-nft.svg';
import IconUnknownToken from 'ui/assets/token-default.svg';

import {
  ContractApprovalItem,
  NftApprovalItem,
  TokenApprovalItem,
  getContractRiskEvaluation,
  makeComputedRiskAboutValues,
  markContractTokenSpender,
  markParentForAssetItemSpender,
} from '@/utils/approval';
import { getTokenSymbol } from '@/ui/utils/token';
import type { WalletControllerType } from '@/ui/utils/WalletContext';

export type ApprovalsData = {
  contractMap: Record<string, ContractApprovalItem>;
  tokenMap: Record<string, TokenApprovalItem>;
  nftMap: Record<string, NftApprovalItem>;
};

export async function fetchApprovalsOnChains({
  openapi,
  address,
  chains,
  queue,
  displayFallbacks = false,
}: {
  openapi: WalletControllerType['openapi'];
  address: string;
  chains: { id: string }[];
  queue: PQueue;
  displayFallbacks?: boolean;
}): Promise<ApprovalsData> {
  const approvals: ApprovalsData = {
    contractMap: {},
    tokenMap: {},
    nftMap: {},
  };

  const withFallback = (value: string, fallback: string) =>
    displayFallbacks ? value || fallback : value;

  const upsertContract = (
    key: string,
    contractFor: ContractApprovalItem['contractFor'],
    chain: string,
    spender: Spender,
    logoUrl: string
  ) => {
    if (!approvals.contractMap[key]) {
      const riskValues = makeComputedRiskAboutValues(contractFor, spender);
      approvals.contractMap[key] = {
        list: [],
        chain,
        type: 'contract',
        contractFor,
        $riskAboutValues: riskValues,
        $contractRiskEvaluation: getContractRiskEvaluation(
          spender.risk_level,
          riskValues
        ),
        risk_level: spender.risk_level,
        risk_alert: spender.risk_alert,
        id: spender.id,
        name: spender.protocol?.name || 'Unknown',
        logo_url: logoUrl,
      };
    }
    return approvals.contractMap[key];
  };

  const fetchNFTApprovals = async (chainId: string) => {
    try {
      const data = await openapi.userNFTAuthorizedList(address, chainId);
      if (!data.total) {
        return;
      }

      data.contracts.forEach((contract) => {
        const spender = contract.spender;
        const contractApproval = upsertContract(
          `${contract.chain}:${spender.id}`,
          'nft-contract',
          chainId,
          spender,
          spender.protocol?.logo_url
        );
        contractApproval.list.push(contract);

        const nftKey = `${contract.chain}:${contract.contract_id}`;
        if (!approvals.nftMap[nftKey]) {
          approvals.nftMap[nftKey] = {
            nftContract: contract,
            list: [],
            type: 'nft',
            $riskAboutValues: makeComputedRiskAboutValues(
              'nft-contract',
              spender
            ),
            risk_level: 'safe',
            id: contract.contract_id,
            name: contract.contract_name,
            logo_url: withFallback(
              (contract as any)?.collection?.logo_url,
              IconUnknownNFT
            ),
            amount: contract.amount,
            chain: chainId,
          };
        }
        approvals.nftMap[nftKey].list.push(
          markParentForAssetItemSpender(
            spender,
            approvals.nftMap[nftKey],
            contractApproval,
            contract
          )
        );
      });

      data.tokens.forEach((token) => {
        const spender = token.spender;
        const contractApproval = upsertContract(
          `${token.chain}:${spender.id}`,
          'nft',
          chainId,
          spender,
          withFallback(spender.protocol?.logo_url, IconUnknownNFT)
        );
        contractApproval.list.push(token);

        const nftKey = `${token.chain}:${token.contract_id}:${token.inner_id}`;
        if (!approvals.nftMap[nftKey]) {
          approvals.nftMap[nftKey] = {
            nftToken: token,
            list: [],
            chain: chainId,
            risk_level: 'safe',
            id: token.contract_id,
            name: token.contract_name,
            logo_url: token.content || (token as any).collection?.logo_url,
            type: 'nft',
            $riskAboutValues: makeComputedRiskAboutValues('nft', spender),
            amount: token.amount,
          };
        }
        approvals.nftMap[nftKey].list.push(
          markParentForAssetItemSpender(
            spender,
            approvals.nftMap[nftKey],
            contractApproval,
            token
          )
        );
      });
    } catch (error) {
      console.error('fetch userNFTAuthorizedList error', error);
    }
  };

  const fetchTokenApprovals = async (chainId: string) => {
    try {
      const data = await openapi.tokenAuthorizedList(address, chainId, {
        restfulPrefix: 'v2',
      });
      if (!data.length) {
        return;
      }

      data.forEach((token) => {
        token.spenders.forEach((spender) => {
          const shapedToken = markContractTokenSpender(token, spender);
          const contractApproval = upsertContract(
            `${token.chain}:${spender.id}`,
            'token',
            token.chain,
            spender,
            spender.protocol?.logo_url
          );
          contractApproval.list.push(shapedToken);

          const tokenKey = `${token.chain}:${shapedToken.id}`;
          if (!approvals.tokenMap[tokenKey]) {
            approvals.tokenMap[tokenKey] = {
              list: [],
              chain: chainId,
              risk_level: 'safe',
              id: shapedToken.id,
              name: displayFallbacks
                ? getTokenSymbol(shapedToken)
                : shapedToken.symbol,
              logo_url: withFallback(shapedToken.logo_url, IconUnknownToken),
              type: 'token',
              $riskAboutValues: makeComputedRiskAboutValues('token', spender),
              balance: shapedToken.balance,
            };
          }
          approvals.tokenMap[tokenKey].list.push(
            markParentForAssetItemSpender(
              spender,
              approvals.tokenMap[tokenKey],
              contractApproval,
              shapedToken
            )
          );
        });
      });
    } catch (error) {
      console.error('fetch tokenAuthorizedList error', error);
    }
  };

  await queue.addAll([
    ...chains.map((chain) => () => fetchNFTApprovals(chain.id)),
    ...chains.map((chain) => () => fetchTokenApprovals(chain.id)),
  ]);

  return approvals;
}
