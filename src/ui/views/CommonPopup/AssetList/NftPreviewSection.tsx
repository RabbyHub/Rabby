import clsx from 'clsx';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from 'antd';

import type {
  CollectionList,
  NFTItem,
} from '@rabby-wallet/rabby-api/dist/types';

import { useWallet } from '@/ui/utils';
import NFTAvatar from '@/ui/views/Dashboard/components/NFT/NFTAvatar';
import { ReactComponent as RcIconJump } from 'ui/assets/tokenDetail/IconJump.svg';

export interface NftPreviewItem {
  nft: NFTItem;
  collection: Omit<CollectionList, 'nft_list'>;
}

interface Props {
  className?: string;
  isLoading: boolean;
  list: NftPreviewItem[];
  onOpenInTab?(): void;
}

export const NftPreviewSection: React.FC<Props> = ({
  className,
  isLoading,
  list,
  onOpenInTab,
}) => {
  const wallet = useWallet();
  const { t } = useTranslation();

  const handleOpenInTab = () => {
    if (onOpenInTab) {
      onOpenInTab();
      return;
    }

    wallet.openInDesktop('/desktop/profile/nft');
    window.close();
  };

  return (
    <div className={className} onClick={handleOpenInTab}>
      <div
        className={clsx(
          'bg-r-neutral-card1 rounded-[8px] p-[12px] overflow-hidden border border-transparent',
          'hover:border-r-blue-default cursor-pointer'
        )}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-[8px] min-w-0 text-[15px] leading-[18px]">
            <div className="text-r-neutral-title-1 font-semibold">
              {t('page.dashboard.home.panel.nft')}
            </div>
            <div className="text-r-neutral-foot font-medium">
              {isLoading ? null : `(${list.length})`}
            </div>
          </div>
          <button
            type="button"
            className={clsx(
              'w-[16px] h-[16px] shrink-0 p-0 border-0 bg-transparent',
              'flex items-center justify-center text-r-neutral-title-1',
              'opacity-80 hover:opacity-100 transition-opacity'
            )}
            aria-label={t('page.dashboard.assets.openInTabV2')}
          >
            <RcIconJump className="w-[14px] h-[14px]" />
          </button>
        </div>
        {isLoading ? (
          <div className="mt-[8px] overflow-hidden">
            <div className="flex items-center gap-[4px]">
              {Array.from({ length: 6 }).map((_, index) => {
                return (
                  <Skeleton.Input
                    key={index}
                    classNames={{
                      root: 'w-[48px] h-[48px] rounded-[4px]',
                      content: 'w-[48px] h-[48px] rounded-[4px]',
                    }}
                    active
                  />
                );
              })}
            </div>
          </div>
        ) : list.length ? (
          <div className="mt-[8px] overflow-hidden">
            <div className="flex w-max items-center gap-[4px]">
              {list.slice(0, 7).map((item) => {
                return (
                  <div
                    key={`${item.collection.chain}-${item.collection.id}-${item.nft.id}`}
                    className="w-[48px] h-[48px] shrink-0 rounded-[4px] overflow-hidden bg-r-neutral-line border-[0.5px] border-rb-neutral-line"
                  >
                    <NFTAvatar
                      className="w-[48px] h-[48px]"
                      type={item.nft?.content_type}
                      content={item.nft?.content}
                      empty={
                        <div className="w-[48px] h-[48px] bg-r-neutral-line flex items-center justify-center rounded-[4px]">
                          <div className="text-[12px] leading-[16px] font-semibold text-r-neutral-foot">
                            NFT
                          </div>
                        </div>
                      }
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
