import React from 'react';
import { Button } from 'antd';
import { useTranslation } from 'react-i18next';

import { Popup } from 'ui/component';
import type { ApprovalItem } from '@/utils/approval';
import type { ApprovalSpenderItemToBeRevoked } from '@/utils/approve';
import { toRevokeItem } from '@/ui/utils/approvals/approvalItem';
import {
  buildSelectionMapForApproval,
  encodeApprovalSpenderKey,
} from '../hooks/useManageApprovalsPage';

type DraftMap = Record<string, ApprovalSpenderItemToBeRevoked>;
export type SpenderArgs = Parameters<typeof encodeApprovalSpenderKey>;

export const ViaPermit2Badge: React.FC<{ className?: string }> = ({
  className,
}) => {
  return (
    <div
      className={className}
      style={{ border: '1px solid var(--r-neutral-line, #e5e9ef)' }}
    >
      Via Permit2
    </div>
  );
};

export function ApprovalDetailPopup<T extends ApprovalItem>({
  approval,
  type,
  draftMap,
  setDraftMap,
  onClose,
  onConfirm,
  spenderArgs,
  contentClassName,
  card,
  title,
  selectAllAsButton,
  renderRow,
}: {
  approval: T | null;
  type: 'contract' | 'assets';
  draftMap: DraftMap;
  setDraftMap: React.Dispatch<React.SetStateAction<DraftMap>>;
  onClose: () => void;
  onConfirm: () => void;
  spenderArgs: (approval: T, member: T['list'][number]) => SpenderArgs;
  contentClassName: string;
  card: (approval: T) => React.ReactNode;
  title: string;
  selectAllAsButton?: boolean;
  renderRow: (row: {
    key: string;
    approval: T;
    member: T['list'][number];
    isSelected: boolean;
    onToggleSelection: () => void;
  }) => React.ReactNode;
}) {
  const { t } = useTranslation();

  const items = React.useMemo(() => {
    if (!approval) {
      return [];
    }

    return approval.list.map((member: T['list'][number]) => {
      const key = encodeApprovalSpenderKey(...spenderArgs(approval, member));
      return {
        key,
        checked: Boolean(draftMap[key]),
        member,
      };
    });
  }, [draftMap, approval, spenderArgs]);

  const allSelected =
    items.length > 0 && items.every((item) => draftMap[item.key]);

  const toggleAll = (current: T) => {
    setDraftMap((previous) => {
      return buildSelectionMapForApproval(
        current,
        type,
        Object.keys(previous).length !== current.list.length
      );
    });
  };
  const selectAllText = allSelected
    ? t('page.manageApprovals.unselectAll')
    : t('page.manageApprovals.selectAll');

  return (
    <Popup
      open={Boolean(approval)}
      onCancel={() => {
        onClose();
        setDraftMap({});
      }}
      closable={false}
      size={540}
      isSupportDarkMode
      styles={{
        body: {
          padding: 0,
        },
      }}
    >
      <div className="bg-r-neutral-bg-2 rounded-t-[16px] h-full pt-[20px] px-[20px]">
        {approval ? (
          <div className={contentClassName}>
            <div className="flex-1 min-h-0 overflow-auto">
              {card(approval)}

              <div className="mt-[20px] flex items-center justify-between gap-[12px] px-[2px]">
                <div className="text-[13px] leading-[16px] text-r-neutral-foot">
                  {title}
                </div>
                {selectAllAsButton ? (
                  <button
                    type="button"
                    onClick={() => toggleAll(approval)}
                    className="h-auto px-0 py-0 text-[13px] leading-[16px] font-medium text-r-blue-default"
                  >
                    {selectAllText}
                  </button>
                ) : (
                  <div
                    onClick={() => toggleAll(approval)}
                    className="cursor-pointer text-[13px] leading-[16px] font-medium text-r-blue-default"
                  >
                    {selectAllText}
                  </div>
                )}
              </div>

              <div className="mt-[8px]">
                <div className="flex flex-col gap-[8px] pb-[8px]">
                  {items.map((item) =>
                    renderRow({
                      key: item.key,
                      approval,
                      member: item.member,
                      isSelected: item.checked,
                      onToggleSelection: () => {
                        setDraftMap((previous) => {
                          const next = { ...previous };
                          if (next[item.key]) {
                            delete next[item.key];
                          } else {
                            const revokeItem = toRevokeItem(
                              ...spenderArgs(approval, item.member)
                            );
                            if (revokeItem) {
                              next[item.key] = revokeItem;
                            }
                          }
                          return next;
                        });
                      },
                    })
                  )}
                </div>
              </div>
            </div>
            <footer className="py-[14px] px-[20px] mx-[-20px] border-t border-rabby-neutral-line">
              <Button
                type="primary"
                block
                className="h-[48px] shrink-0"
                onClick={onConfirm}
                disabled={Object.keys(draftMap).length === 0}
              >
                {t('global.confirm')}
              </Button>
            </footer>
          </div>
        ) : null}
      </div>
    </Popup>
  );
}
