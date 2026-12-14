import React from 'react';
import { Virtuoso } from 'react-virtuoso';

const ListFooter = () => <div className="h-8" />;

export function ApprovalCardList<T>({
  scrollParent,
  items,
  itemKey,
  renderItem,
}: {
  scrollParent: HTMLElement | null;
  items: T[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => React.ReactNode;
}) {
  if (!scrollParent) {
    return null;
  }

  return (
    <Virtuoso
      customScrollParent={scrollParent}
      increaseViewportBy={800}
      data={items}
      computeItemKey={(_, item) => itemKey(item)}
      itemContent={(_, item) => <div className="pb-8">{renderItem(item)}</div>}
      components={{ Footer: ListFooter }}
    />
  );
}
