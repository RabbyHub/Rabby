import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import React, { useCallback, useMemo, useState } from 'react';
import { CommonTable } from '../CommonTable';
import { ColumnType } from 'antd/es/table';
import { UserTwapSliceFill } from '@rabby-wallet/hyperliquid-sdk';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { splitNumberByStep } from '@/ui/utils';
import BigNumber from 'bignumber.js';
import { ReactComponent as RcIconArrowDown } from '@/ui/assets/perps/icon-arrow-down.svg';
import { getPerpsSDK } from '@/ui/views/Perps/sdkManager';
import { useMount } from 'ahooks';
import { useTranslation } from 'react-i18next';
import { usePerpsProPosition } from '../../../hooks/usePerpsProPosition';
import { DashedUnderlineText } from '../../DashedUnderlineText';
import { formatPerpsCoin } from '../../../utils';
import { PerpsDisplayCoinName } from '@/ui/views/Perps/components/PerpsDisplayCoinName';
import { PerpsViewOnlyGuard } from '../../../viewOnly';

type TwapOrder = {
  twapId: number;
  coin: string;
  side: 'A' | 'B';
  sz: string;
  executedSz: string;
  executedNtl: string;
  minutes: number;
  reduceOnly: boolean;
  randomize: boolean;
  timestamp: number;
  status: 'activated' | 'finished' | 'terminated';
  slices: UserTwapSliceFill[];
};

export const Twap: React.FC = () => {
  const {
    twapStates,
    twapHistory,
    twapSliceFills,
    marketDataMap,
  } = useRabbySelector((store) => store.perps);
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();
  const [activeTab, setActiveTab] = useState<'active' | 'history' | 'filled'>(
    'active'
  );
  const [expandedRowKeys, setExpandedRowKeys] = useState<string[]>([]);

  // Merge twapStates and twapHistory
  const activeTwapOrders = useMemo(() => {
    const orders: TwapOrder[] = [];

    // Process twapStates (active orders)
    twapStates.forEach(([twapId, state]) => {
      const slices = twapSliceFills.filter((fill) => fill.twapId === twapId);
      orders.push({
        twapId,
        coin: state.coin,
        side: state.side,
        sz: state.sz,
        executedSz: state.executedSz,
        executedNtl: state.executedNtl,
        minutes: state.minutes,
        reduceOnly: state.reduceOnly,
        randomize: state.randomize,
        timestamp: state.timestamp,
        status: 'activated',
        slices: slices.sort((a, b) => a.fill.time - b.fill.time),
      });
    });

    return orders;
  }, [twapStates, twapSliceFills]);

  const fetchUserTwapSliceFills = useCallback(() => {
    const sdk = getPerpsSDK();
    sdk.info.getUserTwapSliceFills().then((res) => {
      dispatch.perps.patchState({ twapSliceFills: res.slice(0, 2000) });
    });
  }, [dispatch.perps]);

  useMount(() => {
    fetchUserTwapSliceFills();
  });

  const historyTwapOrders = useMemo(() => {
    const orders: TwapOrder[] = [];
    twapHistory.forEach((history) => {
      if (history.status.status === 'activated') {
        return;
      }

      const slices = twapSliceFills.filter(
        (fill) => fill.twapId === history.twapId
      );
      orders.push({
        twapId: history.twapId,
        coin: history.state.coin,
        side: history.state.side,
        sz: history.state.sz,
        executedSz: history.state.executedSz,
        executedNtl: history.state.executedNtl,
        minutes: history.state.minutes,
        reduceOnly: history.state.reduceOnly,
        randomize: history.state.randomize,
        timestamp: history.state.timestamp,
        status: history.status.status,
        slices: slices.sort((a, b) => a.fill.time - b.fill.time),
      });
    });

    return orders;
  }, [twapHistory, twapSliceFills]);

  // Filter by tab
  const filteredOrders = useMemo(() => {
    if (activeTab === 'active') {
      return activeTwapOrders;
    }
    return historyTwapOrders;
  }, [activeTwapOrders, historyTwapOrders, activeTab]);

  const { handleCancelTWAPOrder } = usePerpsProPosition();

  const calculateAveragePrice = (order: TwapOrder) => {
    if (!order.slices.length || Number(order.executedSz) === 0) {
      return '-';
    }

    let totalNotional = new BigNumber(0);
    let totalSize = new BigNumber(0);

    order.slices.forEach((slice) => {
      const px = new BigNumber(slice.fill.px);
      const sz = new BigNumber(slice.fill.sz);
      totalNotional = totalNotional.plus(px.times(sz));
      totalSize = totalSize.plus(sz);
    });

    if (totalSize.isZero()) {
      return '-';
    }

    const pxDecimals = marketDataMap[order.coin]?.pxDecimals ?? 2;

    return `$${splitNumberByStep(
      totalNotional.dividedBy(totalSize).toFixed(pxDecimals)
    )}`;
  };

  const calculateRunningTime = (order: TwapOrder) => {
    const now = Date.now();
    const startTime = order.timestamp;
    const elapsedSeconds = Math.floor((now - startTime) / 1000);
    const totalSeconds = order.minutes * 60;

    const formatTime = (seconds: number) => {
      const mins = Math.floor(seconds / 60);
      const secs = seconds % 60;
      return `${String(mins).padStart(2, '0')}:${String(secs).padStart(
        2,
        '0'
      )}`;
    };

    if (activeTab === 'active') {
      return `${formatTime(elapsedSeconds)} / ${formatTime(totalSeconds)}`;
    }

    return `${formatTime(totalSeconds)} / ${formatTime(totalSeconds)}`;
  };

  // Fill History columns for twapSliceFills
  const fillHistoryColumns = useMemo<ColumnType<UserTwapSliceFill>[]>(
    () => [
      {
        title: t('page.perpsPro.userInfo.tab.time'),
        key: 'time',
        dataIndex: 'time',
        width: 180,
        sorter: (a, b) => a.fill.time - b.fill.time,
        render: (_, record) => (
          <div className="text-[13px] leading-[16px] text-r-neutral-body">
            {dayjs(record.fill.time).format('YYYY/MM/DD HH:mm:ss')}
          </div>
        ),
      },
      {
        title: t('page.perpsPro.userInfo.tab.coin'),
        key: 'coin',
        width: 120,
        dataIndex: 'coin',
        sorter: (a, b) => a.fill.coin.localeCompare(b.fill.coin),
        render: (_, record) => {
          return (
            <div
              className={'group text-[12px] leading-[14px] cursor-pointer'}
              onClick={() => {
                dispatch.perps.updateSelectedCoin(record.fill.coin);
              }}
            >
              <PerpsDisplayCoinName
                item={
                  marketDataMap[record.fill.coin] || { name: record.fill.coin }
                }
                separator="-"
                showDexTag
                baseClassName="group-hover:text-rb-brand-default group-hover:font-bold"
                quoteClassName="text-r-neutral-title-1 group-hover:text-rb-brand-default group-hover:font-bold"
              />
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.direction'),
        key: 'direction',
        width: 120,
        dataIndex: 'direction',
        sorter: (a, b) => a.fill.side.localeCompare(b.fill.side),
        render: (_, record) => {
          const isBuy = record.fill.side === 'B';
          return (
            <div
              className={clsx(
                'text-[12px] leading-[14px]',
                isBuy ? 'text-rb-green-default' : 'text-rb-red-default'
              )}
            >
              {record.fill.dir}
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.averagePrice'),
        key: 'px',
        width: 100,
        dataIndex: 'px',
        sorter: (a, b) => Number(a.fill.px) - Number(b.fill.px),
        render: (_, record) => {
          const pxDecimals = marketDataMap[record.fill.coin]?.pxDecimals ?? 2;
          const px = new BigNumber(record.fill.px).toFixed(pxDecimals);
          return (
            <div className="text-[12px] leading-[14px] text-r-neutral-body">
              {splitNumberByStep(px)}
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.size'),
        key: 'sz',
        width: 120,
        dataIndex: 'sz',
        sorter: (a, b) => Number(a.fill.sz) - Number(b.fill.sz),
        render: (_, record) => (
          <div className="text-[12px] leading-[14px] text-r-neutral-body">
            {splitNumberByStep(Number(record.fill.sz))}{' '}
            {formatPerpsCoin(record.fill.coin)}
          </div>
        ),
      },
      {
        title: t('page.perpsPro.userInfo.tab.tradeValue'),
        key: 'tradeValue',
        width: 120,
        dataIndex: 'tradeValue',
        sorter: (a, b) =>
          new BigNumber(a.fill.px).times(a.fill.sz).toNumber() -
          new BigNumber(b.fill.px).times(b.fill.sz).toNumber(),
        render: (_, record) => (
          <div className="text-[12px] leading-[14px] text-r-neutral-body">
            {splitNumberByStep(
              new BigNumber(record.fill.px)
                .times(new BigNumber(record.fill.sz).abs())
                .toFixed(2)
            )}{' '}
            USD
          </div>
        ),
      },
      {
        title: t('page.perpsPro.userInfo.tab.fee'),
        key: 'fee',
        width: 80,
        dataIndex: 'fee',
        render: (_, record) => {
          const fee = (record.fill as any).fee;
          if (!fee) {
            return (
              <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
                -
              </div>
            );
          }
          return (
            <div className="text-[12px] leading-[14px] text-r-neutral-body">
              {splitNumberByStep(Number(fee).toFixed(2))} USD
            </div>
          );
        },
      },
      {
        title: (
          <DashedUnderlineText
            tooltipText={t('page.perpsPro.userInfo.tab.closedPnlTooltip')}
          >
            {t('page.perpsPro.userInfo.tab.closedPnl')}
          </DashedUnderlineText>
        ),
        key: 'closedPnl',
        width: 130,
        render: (_, record) => {
          const closedPnl =
            Number(record.fill.closedPnl) - Number(record.fill.fee);
          if (!closedPnl || Number(closedPnl) === 0) {
            return (
              <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
                -
              </div>
            );
          }
          const pnlValue = Number(closedPnl);
          return (
            <div
              className={clsx(
                'text-[12px] leading-[14px]',
                pnlValue >= 0 ? 'text-rb-green-default' : 'text-rb-red-default'
              )}
            >
              {pnlValue >= 0 ? '+' : ''}
              {splitNumberByStep(pnlValue.toFixed(2))} USD
            </div>
          );
        },
      },
    ],
    [marketDataMap, t, dispatch]
  );

  const columns = useMemo<ColumnType<TwapOrder>[]>(() => {
    const activeColumns = [
      {
        title: t('page.perpsPro.userInfo.tab.terminate'),
        key: 'terminate',
        width: 100,
        render: (_, record) => {
          return (
            <div className="flex items-center">
              <PerpsViewOnlyGuard>
                <div
                  className="text-12 px-12 h-24 flex items-center justify-center bg-rb-red-light-1 text-rb-red-default cursor-pointer rounded-[3px]"
                  onClick={() =>
                    handleCancelTWAPOrder({
                      coin: record.coin,
                      twapId: record.twapId,
                    })
                  }
                >
                  {t('page.perpsPro.userInfo.terminate')}
                </div>
              </PerpsViewOnlyGuard>
            </div>
          );
        },
      },
    ];

    const commonColumns = [
      {
        title: t('page.perpsPro.userInfo.tab.coin'),
        dataIndex: 'coin',
        key: 'coin',
        width: 200,
        sorter: (a, b) => a.coin.localeCompare(b.coin),
        render: (_, record) => {
          const isExpanded = expandedRowKeys.includes(
            `${record.twapId}-${record.status}`
          );
          const sideName = record.side === 'B' ? 'Long' : 'Short';
          const sliceCount = record.slices.length;
          const canExpand = record.slices.length > 0;
          return (
            <div
              className={clsx(
                'absolute top-0 left-0 right-0 bottom-0',
                'flex flex-col justify-center',
                'pl-[12px] py-[8px]',
                record.side === 'B' ? 'is-long-bg' : 'is-short-bg'
              )}
            >
              <div
                className={clsx(
                  'flex gap-[4px]',
                  canExpand && 'cursor-pointer'
                )}
                onClick={() => {
                  if (!canExpand) {
                    return;
                  }

                  setExpandedRowKeys((prev) =>
                    prev.includes(`${record.twapId}-${record.status}`)
                      ? prev.filter(
                          (key) => key !== `${record.twapId}-${record.status}`
                        )
                      : [...prev, `${record.twapId}-${record.status}`]
                  );
                }}
              >
                <div className="flex flex-col gap-[4px]">
                  <div className="text-[13px] leading-[16px] text-r-neutral-title-1 gap-6 flex items-center flex-row">
                    <span
                      className="group cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        dispatch.perps.updateSelectedCoin(record.coin);
                      }}
                    >
                      <PerpsDisplayCoinName
                        item={
                          marketDataMap[record.coin] || { name: record.coin }
                        }
                        separator="-"
                        showDexTag
                        baseClassName="group-hover:text-rb-brand-default group-hover:font-bold"
                        quoteClassName="text-r-neutral-title-1 group-hover:text-rb-brand-default group-hover:font-bold"
                      />
                    </span>
                    {canExpand && (
                      <RcIconArrowDown
                        className={clsx(
                          'text-r-neutral-body',
                          isExpanded && 'rotate-180'
                        )}
                      />
                    )}
                  </div>
                  <div className="text-[12px] leading-[14px] text-rb-neutral-secondary">
                    {sideName} ({sliceCount} slices)
                  </div>
                </div>
              </div>
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.size'),
        dataIndex: 'sz',
        key: 'sz',
        width: 150,
        sorter: (a, b) => Number(a.sz) - Number(b.sz),
        render: (_, record) => {
          const executedPct = new BigNumber(record.executedSz)
            .dividedBy(record.sz)
            .times(100)
            .toFixed(1);

          return (
            <div className="text-[12px] leading-[14px]  flex flex-col gap-[4px] text-rb-neutral-body">
              <div className="flex items-center gap-[4px]">
                {record.executedSz}
                {record.randomize && (
                  <span className="text-rb-orange-default text-[12px] leading-[14px]">
                    {t('page.perpsPro.userInfo.randomized')}
                  </span>
                )}
              </div>
              <div className="text-rb-neutral-secondary">
                {record.executedSz} / {Number(record.sz)}
              </div>
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.averagePrice'),
        key: 'avgPrice',
        width: 130,
        render: (_, record) => {
          return (
            <div className="text-[12px] leading-[14px]  text-r-neutral-body">
              {calculateAveragePrice(record)}
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.runningTimeTotal'),
        key: 'runningTime',
        width: 180,
        render: (_, record) => {
          return (
            <div className="text-[12px] leading-[14px]  text-r-neutral-body">
              {calculateRunningTime(record)}
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.status'),
        dataIndex: 'status',
        key: 'status',
        width: 120,
        sorter: (a, b) => a.status.localeCompare(b.status),
        render: (_, record) => {
          const statusText =
            record.status === 'activated'
              ? t('page.perpsPro.userInfo.twap.activated')
              : record.status === 'finished'
              ? t('page.perpsPro.userInfo.twap.completed')
              : t('page.perpsPro.userInfo.twap.terminated');

          const statusColor =
            record.status === 'activated'
              ? 'text-rb-green-default'
              : record.status === 'finished'
              ? 'text-rb-neutral-foot'
              : 'text-rb-red-default';

          return (
            <div className={clsx('text-[12px] leading-[14px] ', statusColor)}>
              {statusText}
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.reduceOnly'),
        dataIndex: 'reduceOnly',
        key: 'reduceOnly',
        width: 100,
        sorter: (a, b) => Number(a.reduceOnly) - Number(b.reduceOnly),
        render: (_, record) => {
          return (
            <div className="text-[12px] leading-[14px]  text-r-neutral-title-1">
              {record.reduceOnly
                ? t('page.perpsPro.userInfo.yes')
                : t('page.perpsPro.userInfo.no')}
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.creationTime'),
        key: 'time',
        dataIndex: 'time',
        width: 180,
        sorter: (a, b) => a.timestamp - b.timestamp,
        render: (_, record) => {
          return (
            <div className="text-[12px] leading-[14px]  text-r-neutral-body">
              {dayjs(record.timestamp).format('YYYY/MM/DD HH:mm:ss')}
            </div>
          );
        },
      },
    ];

    const columns =
      activeTab === 'active'
        ? [...commonColumns, ...activeColumns]
        : [...commonColumns];

    return columns;
  }, [
    expandedRowKeys,
    handleCancelTWAPOrder,
    activeTab,
    t,
    dispatch.perps,
    marketDataMap,
  ]);

  // Expanded row render
  const expandedRowRender = (record: TwapOrder) => {
    const commonColumns: ColumnType<UserTwapSliceFill>[] = [
      {
        title: t('page.perpsPro.userInfo.tab.slice'),
        key: 'index',
        width: 200,
        render: (_, __, index) => (
          <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
            Slice #{index + 1}
          </div>
        ),
      },
      {
        title: t('page.perpsPro.userInfo.tab.size'),
        width: 150,
        render: (_, slice) => (
          <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
            {splitNumberByStep(Number(slice.fill.sz))}{' '}
            {formatPerpsCoin(record.coin)}
          </div>
        ),
      },
      {
        title: t('page.perpsPro.userInfo.tab.averagePrice'),
        width: 130,
        render: (_, slice) => (
          <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
            ${splitNumberByStep(Number(slice.fill.px))}
          </div>
        ),
      },
      {
        title: t('page.perpsPro.userInfo.tab.runningTimeTotal'),
        width: 180,
        render: (_, slice) => {
          const sliceTime = dayjs(slice.fill.time).format('HH:mm:ss');
          return (
            <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
              {sliceTime}
            </div>
          );
        },
      },
      {
        title: t('page.perpsPro.userInfo.tab.status'),
        width: 120,
        render: () => (
          <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
            -
          </div>
        ),
      },
      {
        title: t('page.perpsPro.userInfo.tab.reduceOnly'),
        width: 100,
        render: () => (
          <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
            -
          </div>
        ),
      },
      {
        title: t('page.perpsPro.userInfo.tab.creationTime'),
        width: 180,
        render: (_, slice) => (
          <div className="text-[12px] leading-[14px] text-rb-neutral-foot">
            -
          </div>
        ),
      },
    ];

    const activeColumns: ColumnType<UserTwapSliceFill>[] = [
      {
        title: '',
        width: 100,
        render: () => null,
      },
    ];

    const sliceColumns =
      activeTab === 'active'
        ? [...commonColumns, ...activeColumns]
        : [...commonColumns];

    return (
      <CommonTable
        dataSource={record.slices}
        columns={sliceColumns}
        pagination={false}
        showHeader={false}
        rowHeight={28}
        rowKey={(slice) =>
          `${record.twapId}-${record.status}-${slice.fill.tid}`
        }
      />
    );
  };

  return (
    <div className="flex flex-col h-full">
      {/* Tabs */}
      <div className="flex items-center gap-[6px] ml-12 my-6 font-medium">
        <div
          className={clsx(
            'px-[12px] py-[6px] text-12 rounded-[6px] cursor-pointer',
            activeTab === 'active'
              ? 'text-rb-neutral-body bg-rb-neutral-bg-2'
              : 'text-rb-neutral-foot hover:text-rb-neutral-body'
          )}
          onClick={() => setActiveTab('active')}
        >
          {t('page.perpsPro.userInfo.active')}
        </div>
        <div
          className={clsx(
            'px-[12px] py-[6px] text-12 rounded-[6px] cursor-pointer',
            activeTab === 'history'
              ? 'text-rb-neutral-body bg-rb-neutral-bg-2'
              : 'text-rb-neutral-foot hover:text-rb-neutral-body'
          )}
          onClick={() => setActiveTab('history')}
        >
          {t('page.perpsPro.userInfo.history')}
        </div>
        <div
          className={clsx(
            'px-[12px] py-[6px] text-12 rounded-[6px] cursor-pointer',
            activeTab === 'filled'
              ? 'text-rb-neutral-body bg-rb-neutral-bg-2'
              : 'text-rb-neutral-foot hover:text-rb-neutral-body'
          )}
          onClick={() => setActiveTab('filled')}
        >
          {t('page.perpsPro.userInfo.fillHistory')}
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        {activeTab === 'filled' ? (
          <CommonTable
            emptyMessage={t('page.perpsPro.userInfo.emptyMessage.fillHistory')}
            dataSource={twapSliceFills}
            columns={fillHistoryColumns}
            pagination={false}
            bordered={false}
            showSorterTooltip={false}
            rowKey={(record) => `${record.twapId}-${record.fill.tid}`}
            defaultSortField="time"
            defaultSortOrder="descend"
            virtual
            rowHeight={28}
          />
        ) : (
          <CommonTable
            emptyMessage={
              activeTab === 'active'
                ? t('page.perpsPro.userInfo.emptyMessage.activeTwap')
                : t('page.perpsPro.userInfo.emptyMessage.twapHistory')
            }
            dataSource={filteredOrders}
            columns={columns}
            pagination={false}
            bordered={false}
            showSorterTooltip={false}
            rowKey={(record) => `${record.twapId}-${record.status}`}
            defaultSortField="time"
            defaultSortOrder="descend"
            expandable={{
              expandedRowKeys,
              expandedRowRender,
              showExpandColumn: false,
            }}
          />
        )}
      </div>
    </div>
  );
};
