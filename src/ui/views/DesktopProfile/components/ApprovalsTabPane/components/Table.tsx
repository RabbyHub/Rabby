import React, { useCallback, useMemo } from 'react';
import { ConfigProvider, Empty, Table } from 'antd';
import { mergeSlotClassNames, SLOT_CLASS_NAMES } from '@/ui/style/antdTheme';
import type { TableProps } from 'antd';
import type { ColumnType } from 'antd/es/table';
import type { SorterResult } from 'antd/es/table/interface';

import { cn } from '@/ui/utils/cn';
import { ROW_HEIGHT } from '../constant';

import { ReactComponent as RcIconNoMatchCC } from '../icons/no-match-cc.svg';
import { useTranslation } from 'react-i18next';

// Module-level so ConfigProvider's context keeps its identity across renders.
const SPIN_CONFIG = {
  classNames: mergeSlotClassNames(SLOT_CLASS_NAMES.spin, {
    root: 'am-virtual-table-spin',
    container: 'am-virtual-table-spin-container',
  }),
};

function TableBodyEmpty({
  isLoading,
  loadingText = 'Loading...',
  emptyText = 'No Match',
}: {
  isLoading?: boolean;
  loadingText?: string;
  emptyText?: string;
}) {
  return (
    <Empty
      className="am-virtual-table-empty"
      classNames={{
        root: 'am-virtual-table-empty-root',
        image: 'am-virtual-table-empty-image',
        description: 'am-virtual-table-empty-description',
      }}
      image={
        <RcIconNoMatchCC className="w-[52px] h-[52px] text-r-neutral-body" />
      }
      description={isLoading ? loadingText : emptyText}
    />
  );
}

/**
 * antd's body cell with its content in an inner div, which draws the row:
 * its background and borders, and on the web page the card that the cell's
 * top padding sets apart from the row above.
 */
function BodyCell({
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...props}>
      <div className="am-virtual-table-cell-inner">{children}</div>
    </div>
  );
}

const COMPONENTS = { body: { cell: BodyCell } };

/** The widths are shares of the table's width, which the columns fill. */
export type VirtualTableColumn<RecordType> = ColumnType<RecordType> & {
  width: number;
};

export type HandleClickTableRow<T> = (ctx: {
  event: React.MouseEvent;
  record: T;
  rowIndex: number;
}) => void;

export function VirtualTable<RecordType extends object>({
  columns,
  dataSource,
  loading,
  className,
  onChange,
  scrollY,
  sortedInfo,
  emptyText = 'No Data',
  onClickRow,
  getRowHeight,
  rowClassName,
}: {
  columns: VirtualTableColumn<RecordType>[];
  dataSource: RecordType[];
  loading?: boolean;
  className?: string;
  onChange?: TableProps<RecordType>['onChange'];
  /** The body grows with its rows up to this height, then scrolls. */
  scrollY: number;
  sortedInfo?: SorterResult<RecordType>;
  emptyText?: string;
  onClickRow?: HandleClickTableRow<RecordType>;
  /** Height of a row, ROW_HEIGHT by default */
  getRowHeight?: (record: RecordType) => number;
  rowClassName?: (record: RecordType) => string | false | undefined;
}) {
  const { t } = useTranslation();
  const sortingKey = sortedInfo?.columnKey;

  // antd's virtual table reads a percent width against scroll.x. With
  // scroll.x at 1px, the columns add up to 1px and antd scales them up to the
  // table's width, so they keep their shares at any width.
  const mergedColumns = useMemo(() => {
    const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
    return columns.map(
      (column): ColumnType<RecordType> => ({
        ...column,
        width: `${(column.width / totalWidth) * 100}%`,
        onCell: () => ({
          className: cn(
            `column-cell-J_key-${column.key}`,
            column.key === sortingKey && 'is-sorting-cell'
          ),
        }),
      })
    );
  }, [columns, sortingKey]);

  // Rows are keyed by position, as before antd drew them.
  const rowIndexes = useMemo(
    () => new Map(dataSource.map((record, index) => [record, index])),
    [dataSource]
  );
  const rowKey = useCallback((record: RecordType) => rowIndexes.get(record)!, [
    rowIndexes,
  ]);

  // Each row is exactly getRowHeight tall and its cells stretch to fill it.
  // Taller cell content spills into the cells' vertical padding instead of
  // growing the row.
  const onRow = useCallback(
    (record: RecordType, rowIndex?: number) => ({
      className: cn('h-(--am-row-height)', rowClassName?.(record)),
      style: {
        '--am-row-height': `${getRowHeight?.(record) ?? ROW_HEIGHT}px`,
      } as React.CSSProperties,
      onClick: (event: React.MouseEvent) =>
        onClickRow?.({ event, record, rowIndex: rowIndex! }),
    }),
    [getRowHeight, onClickRow, rowClassName]
  );

  const locale = useMemo(
    () => ({
      emptyText: (
        <TableBodyEmpty
          isLoading={loading}
          loadingText={t(
            'page.approvals.component.table.bodyEmpty.loadingText'
          )}
          emptyText={emptyText}
        />
      ),
    }),
    [loading, t, emptyText]
  );

  return (
    <ConfigProvider spin={SPIN_CONFIG}>
      <Table<RecordType>
        virtual
        className={cn('am-virtual-table', className)}
        columns={mergedColumns}
        dataSource={dataSource}
        loading={loading}
        onChange={onChange}
        scroll={{ x: 1, y: scrollY }}
        rowKey={rowKey}
        onRow={onRow}
        rowHoverable={false}
        components={COMPONENTS}
        locale={locale}
        pagination={false}
        showHeader={!!dataSource.length}
      />
    </ConfigProvider>
  );
}
