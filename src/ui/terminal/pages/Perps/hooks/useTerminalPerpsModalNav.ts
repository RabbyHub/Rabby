import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import { useSearchParams } from 'react-router';
import { ALL_PERPS_QUOTE_ASSETS } from '@/utils/perps/quoteAsset';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import type { PerpsPopupAction, Position } from '../types';

const actionsList: PerpsPopupAction[] = [
  'deposit',
  'withdraw',
  'swap',
  'enable-unified',
  'transfer-to-perps',
];
const asAction = (v: string | null) => actionsList.find((a) => a === v);
const asAsset = (v: string | null) =>
  ALL_PERPS_QUOTE_ASSETS.find((a) => a === v);
type Params = {
  source?: PerpsQuoteAsset;
  target?: PerpsQuoteAsset;
  disableSwitch?: boolean;
  next?: PerpsPopupAction;
};
const keys = {
  source: 'perpsSource',
  target: 'perpsTarget',
  disableSwitch: 'perpsDisableSwitch',
  next: 'perpsNext',
};
export type MarketTarget = {
  coin?: string;
  currentLeverage?: number;
  maxLeverage?: number;
  marginMode?: 'cross' | 'isolated';
  anchorElement?: HTMLElement | null;
};
export type LocalModal =
  | ({ type: 'leverage' | 'marginMode' } & MarketTarget)
  | { type: 'settingsDrawer' }
  | { type: 'editMargin'; position: Position }
  | { type: 'positionTpSl'; position: Position; partial: boolean }
  | {
      type: 'closePosition';
      position: Position;
      mode: 'market' | 'limit' | 'reverse';
    }
  | {
      type: 'closeAll';
      snapshot: import('./useTerminalPerpsTrading').PositionSnapshot;
    };

export function useTerminalPerpsModalNav() {
  const [params, setParams] = useSearchParams();
  const [modal, openModal] = useState<LocalModal | null>(null);
  const actionsParam = params.get('actions') || '';
  const actions = useMemo(
    () =>
      actionsParam
        .split(',')
        .map((v) => asAction(v.trim()))
        .filter((v): v is PerpsPopupAction => !!v),
    [actionsParam]
  );
  const action = actions[actions.length - 1] ?? null;
  const next = asAction(params.get(keys.next));
  const source = asAsset(params.get(keys.source));
  const target = asAsset(params.get(keys.target));
  const disableSwitch = params.get(keys.disableSwitch) === 'true';

  const write = useCallback(
    (stack: PerpsPopupAction[], options: Params = {}) => {
      const updated = new URLSearchParams(params);
      if (!stack.length || !actions.length)
        Object.values(keys).forEach((key) => updated.delete(key));
      if (stack.length) updated.set('actions', stack.join(','));
      else updated.delete('actions');
      for (const key of Object.keys(options) as (keyof Params)[]) {
        const v = options[key];
        if (v) updated.set(keys[key], String(v));
        else updated.delete(keys[key]);
      }
      setParams(updated);
    },
    [params, actions.length, setParams]
  );

  const openPerpsPopup = useCallback(
    (name: PerpsPopupAction, options?: Params) =>
      write(name === action ? actions : [...actions, name], options),
    [write, action, actions]
  );
  const closePerpsPopup = useCallback(() => write(actions.slice(0, -1)), [
    write,
    actions,
  ]);
  const advancePerpsPopup = useCallback(
    () =>
      next && action
        ? write([...actions.slice(0, -1), next], { next: undefined })
        : closePerpsPopup(),
    [next, action, write, actions, closePerpsPopup]
  );
  const closeModal = useCallback(() => openModal(null), []);

  return useMemo(
    () => ({
      modal,
      openModal,
      closeModal,
      actions,
      action,
      next,
      source,
      target,
      disableSwitch,
      openPerpsPopup,
      closePerpsPopup,
      advancePerpsPopup,
    }),
    [
      modal,
      closeModal,
      actions,
      action,
      next,
      source,
      target,
      disableSwitch,
      openPerpsPopup,
      closePerpsPopup,
      advancePerpsPopup,
    ]
  );
}
export const PerpsNavContext = createContext<ReturnType<
  typeof useTerminalPerpsModalNav
> | null>(null);
export function usePerpsNav() {
  const value = useContext(PerpsNavContext);
  if (!value) throw new Error('Missing Perps navigation');
  return value;
}
