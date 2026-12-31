import React, {
  useMemo,
  useRef,
  useState,
  useContext,
  useLayoutEffect,
} from 'react';
import { cn } from '@/ui/utils/cn';
import { useTranslation } from 'react-i18next';
import { useWallet } from '@/ui/utils';
import { useTerminalPerpsStore as store } from '../../../store';
import {
  useTerminalPerpsOrders,
  assertPosition,
} from '../../../hooks/useTerminalPerpsTrading';
import { usePerpsNav } from '../../../hooks/useTerminalPerpsModalNav';
import { useOrderConfirm } from '../../TradingPanel/modal/OrderConfirmProvider';
import { terminalPerpsToast as toast } from '../../PerpsToast';
import { PerpsTip } from '../../common';
import { PositionProps } from '../PositionSummary';
import { DismissLock } from '../PerpsDialog';
import { ReadOnly } from '../controls';
import { PositionFormatData } from './format';
import {
  PositionTpSlOrder,
  TpSlCommand,
  TpSlCommandLeg,
  TpSlScope,
  collectPositionTpSlOrders,
  findPlacedPartialTpSlLegs,
  groupTpSlOrders,
  isTpSlCommandStale,
} from '../../../positionTpSl';
import {
  PositionTpSlPositionCard,
  PositionTpSlTitleBar,
} from './PositionTpSlHeader';
import { PositionTpSlTabs } from './PositionTpSlTabs';
import { TpSlConfirmPage } from './TpSlConfirmPage';
import { TpSlForm } from './TpSlForm';
import { TpSlIntroCard } from './TpSlIntroCard';
import { TpSlOrderList } from './TpSlOrderList';

type TpSlBodyPage = 'root' | 'add' | 'modify';
const CANCEL_ALL_KEY = -1;
const TABS: TpSlScope[] = ['partial', 'position'];
export function PositionTpSlModal({
  position: raw,
  market: marketData,
  partial,
}: PositionProps & { partial: boolean }) {
  const { t } = useTranslation(),
    wallet = useWallet(),
    { closeModal: onClose } = usePerpsNav();
  const lock = useContext(DismissLock);
  const request = useOrderConfirm();
  const trade = useTerminalPerpsOrders();
  const login = store((s) => s.isLogin);
  const openOrders = store((s) => s.openOrders);
  const direction = Number(raw.szi) > 0 ? 'Long' : 'Short';
  const position: PositionFormatData = {
    coin: raw.coin,
    direction,
    leverage: raw.leverage.value,
    entryPx: raw.entryPx || '',
    liquidationPx: raw.liquidationPx || '',
    size: String(Math.abs(Number(raw.szi))),
  };
  const markPrice = Number(marketData.markPx);
  const orders = useMemo(
    () => collectPositionTpSlOrders(openOrders, { coin: raw.coin, direction }),
    [openOrders, raw.coin, direction]
  );
  const [tab, setTab] = useState<TpSlScope>(partial ? 'partial' : 'position');
  const [bodyPage, setPage] = useState<TpSlBodyPage>('root');
  const [editingOrder, setEditingOrder] = useState<PositionTpSlOrder>();
  const [submitting, setSubmitting] = useState(false);
  const [formResetKey, setFormResetKey] = useState(0);
  const [cancelingOid, setCancelingOid] = useState<number | null>(null);
  const inFlightRef = useRef(false);
  const busy = submitting || cancelingOid !== null;
  const [introVisible, setIntroVisible] = useState({
    partial: false,
    position: false,
  });
  useLayoutEffect(() => {
    const shown = store.getState().tpslIntroShown;
    if (shown[tab]) return;
    store.setState({ tpslIntroShown: { ...shown, [tab]: true } });
    setIntroVisible((prev) => ({ ...prev, [tab]: true }));
    void wallet.setPerpsTpslIntroShown(tab).catch(toast.error);
  }, [tab, wallet]);
  function goRoot() {
    setPage('root');
    setEditingOrder(undefined);
  }
  const partialGroups = groupTpSlOrders(orders, 'partial', direction);
  const positionGroups = groupTpSlOrders(orders, 'position', direction);
  const partialOrders = [
    ...partialGroups.takeProfit,
    ...partialGroups.stopLoss,
  ];
  const positionOrders = [
    ...positionGroups.takeProfit,
    ...positionGroups.stopLoss,
  ];
  async function execute(command: TpSlCommand) {
    if (inFlightRef.current) return;
    const live = assertPosition(raw);
    const state = store.getState();
    const mark =
      state.wsActiveAssetCtx?.coin === raw.coin
        ? state.wsActiveAssetCtx.ctx.markPx
        : state.marketDataMap[raw.coin]?.markPx;
    if (
      !mark ||
      isTpSlCommandStale(command, {
        direction,
        markPrice: mark,
        liquidationPrice: live.liquidationPx || '',
      })
    )
      throw new Error(t('page.perpsPro.positionTpSl.contextChanged'));
    inFlightRef.current = true;
    lock?.(true);
    setSubmitting(true);
    const modifies = command.legs.filter((l) => l.action === 'modify');
    const creates = command.legs.filter((l) => l.action === 'create');
    const trigger = (leg: TpSlCommandLeg) => ({
      triggerPx: leg.triggerPrice,
      tpsl: leg.kind === 'takeProfit' ? ('tp' as const) : ('sl' as const),
    });
    let applied = false;
    try {
      if (command.scope === 'partial') {
        if (modifies.length) {
          const leg = modifies[0];
          await trade.modifyOrder(raw, {
            ...trigger(leg),
            oid: leg.oid!,
            size: leg.size!,
          });
        } else
          await trade.placePartialTpSlOrders(
            raw,
            creates.map((l) => ({ ...trigger(l), size: l.size! }))
          );
      } else {
        if (modifies.length) {
          await trade.modifyPositionTpSl(
            raw,
            modifies.map((l) => ({ ...trigger(l), oid: l.oid! }))
          );
          applied = true;
        }
        if (creates.length) {
          if (store.getState().currentAccount !== state.currentAccount)
            throw new Error('Trading session changed');
          await trade.setPositionTpSl(raw, {
            enabled: true,
            tpTriggerPx: creates.find((l) => l.kind === 'takeProfit')
              ?.triggerPrice,
            slTriggerPx: creates.find((l) => l.kind === 'stopLoss')
              ?.triggerPrice,
          });
        }
      }
      toast.success(t('page.perpsPro.positionTpSl.submitted'));
      if (command.scope === 'position') onClose();
      else {
        setFormResetKey((n) => n + 1);
        goRoot();
      }
    } catch (error) {
      const fresh = collectPositionTpSlOrders(
        store.getState().openOrders,
        position
      );
      const known = new Set(orders.map((o) => o.oid));
      if (
        applied ||
        findPlacedPartialTpSlLegs(creates, fresh, known).length ||
        fresh.some((o) => o.scope === 'position' && !known.has(o.oid))
      ) {
        toast.info(t('page.perpsPro.positionTpSl.partialSubmitted'));
        setFormResetKey((n) => n + 1);
        goRoot();
      } else throw error;
    } finally {
      inFlightRef.current = false;
      lock?.(false);
      setSubmitting(false);
    }
  }
  const handleFormSubmit = (command: TpSlCommand) => {
    if (!login || busy) return;
    void request({
      type: 'tpsl',
      dontShowAgainText: t('page.perpsPro.orderConfirm.dontShowAgain', {
        orderType: t('page.perpsPro.orderConfirm.orderTypeName.tpsl'),
      }),
      content: () => ({
        title: t('page.perpsPro.positionTpSl.confirmTitle'),
        children: (
          <TpSlConfirmPage
            command={command}
            position={position}
            marketData={marketData}
            markPrice={markPrice}
          />
        ),
      }),
      submit: () => execute(command),
    });
  };
  async function cancelOrders(targets: PositionTpSlOrder[], key: number) {
    if (!login || inFlightRef.current || !targets.length) return;
    inFlightRef.current = true;
    lock?.(true);
    setCancelingOid(key);
    try {
      const items = targets.map((o) => ({ coin: raw.coin, oid: o.oid }));
      if (items.length === 1) await trade.cancelOrder(items[0]);
      else await trade.cancelOrders(items);
    } catch (error) {
      toast.error(error);
    } finally {
      inFlightRef.current = false;
      lock?.(false);
      setCancelingOid(null);
    }
  }
  const handleCancelExisting = (order: PositionTpSlOrder) =>
    cancelOrders([order], order.oid);
  const renderIntro = (key: TpSlScope) =>
    introVisible[key] ? (
      <TpSlIntroCard
        scope={key}
        onDismiss={() => setIntroVisible((prev) => ({ ...prev, [key]: false }))}
      />
    ) : null;

  const positionHint = (
    <div className="flex items-center gap-6 text-term-text-foot">
      <PerpsTip hint={t('page.perpsPro.positionTpSl.introPositionDesc')} />
      {t('page.perpsPro.positionTpSl.whatIsPositionTpSl')}
    </div>
  );
  const formCommon = {
    position,
    marketData,
    markPrice,
    submitting,
    cancelingOid,
    onSubmit: handleFormSubmit,
  };

  // Both tabs stay mounted (the inactive one hidden) so switching tabs keeps
  // unsubmitted input. Tabs only show on the root page, so a hidden tab is
  // always at its root.
  const renderTabBody = (key: TpSlScope) => {
    const tabPage: TpSlBodyPage = key === tab ? bodyPage : 'root';
    const intro = renderIntro(key);
    if (key === 'partial') {
      if (tabPage === 'add') {
        return (
          <TpSlForm
            key="partial-add"
            mode="partialAdd"
            variant="page"
            {...formCommon}
          />
        );
      }
      if (tabPage === 'modify' && editingOrder) {
        return (
          <TpSlForm
            key={`partial-modify-${editingOrder.oid}`}
            mode="partialModify"
            variant="page"
            editingOrder={editingOrder}
            {...formCommon}
          />
        );
      }
      if (partialOrders.length > 0) {
        return (
          <TpSlOrderList
            scope="partial"
            groups={partialGroups}
            position={position}
            marketData={marketData}
            markPrice={markPrice}
            header={intro}
            busy={busy}
            cancelingOid={cancelingOid}
            cancelAllKey={CANCEL_ALL_KEY}
            onAdd={() => setPage('add')}
            onModify={(order) => {
              setEditingOrder(order);
              setPage('modify');
            }}
            onCancel={(order) => cancelOrders([order], order.oid)}
            onCancelAll={() => cancelOrders(partialOrders, CANCEL_ALL_KEY)}
          />
        );
      }
      return (
        <TpSlForm
          key={`partial-root-${formResetKey}`}
          mode="partialAdd"
          variant="root"
          header={intro}
          {...formCommon}
        />
      );
    }

    const tpOrder = positionGroups.takeProfit[0];
    const slOrder = positionGroups.stopLoss[0];
    if (tabPage === 'modify') {
      return (
        <TpSlForm
          key="position-modify"
          mode="positionModify"
          variant="page"
          existingOrders={{ takeProfit: tpOrder, stopLoss: slOrder }}
          onCancelExisting={handleCancelExisting}
          {...formCommon}
        />
      );
    }
    if (positionOrders.length > 0) {
      return (
        <TpSlOrderList
          scope="position"
          groups={positionGroups}
          position={position}
          marketData={marketData}
          markPrice={markPrice}
          header={intro}
          busy={busy}
          cancelingOid={cancelingOid}
          cancelAllKey={CANCEL_ALL_KEY}
          onAddSide={() => setPage('modify')}
          onModify={() => setPage('modify')}
          onCancel={(order) => cancelOrders([order], order.oid)}
          onCancelAll={() => cancelOrders(positionOrders, CANCEL_ALL_KEY)}
        />
      );
    }
    return (
      <TpSlForm
        key="position-root"
        mode="positionCreate"
        variant="root"
        header={intro}
        extra={positionHint}
        {...formCommon}
      />
    );
  };

  const title = t(
    'page.perpsPro.positionTpSl.' +
      (bodyPage === 'add'
        ? 'addTitle'
        : bodyPage === 'modify'
        ? tab === 'position'
          ? 'modifyPositionTitle'
          : 'modifyTitle'
        : 'title')
  );
  return (
    <div className="flex h-[780px] max-h-[calc(100dvh-40px)] flex-col bg-term-bg-1">
      <PositionTpSlTitleBar
        title={title}
        onBack={bodyPage === 'root' ? undefined : goRoot}
        onClose={onClose}
        disabled={busy}
      />
      <div className="flex shrink-0 flex-col gap-24 px-20 pt-12">
        <PositionTpSlPositionCard
          position={position}
          marketData={marketData}
          markPrice={markPrice}
        />
        {bodyPage === 'root' && (
          <PositionTpSlTabs value={tab} onChange={setTab} disabled={busy} />
        )}
      </div>
      {!login && <ReadOnly />}
      {TABS.map((key) => (
        <fieldset
          disabled={!login || busy}
          hidden={key !== tab}
          key={key}
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col',
            key === tab ? 'flex' : 'hidden'
          )}
        >
          {renderTabBody(key)}
        </fieldset>
      ))}
    </div>
  );
}
