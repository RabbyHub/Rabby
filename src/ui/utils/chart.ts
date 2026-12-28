import type { MouseHandlerDataParam } from 'recharts';

export const getActiveChartEntry = <T>(
  state: MouseHandlerDataParam,
  data: readonly T[] | undefined
): T | undefined => {
  if (!state.isTooltipActive || state.activeTooltipIndex == null) {
    return undefined;
  }
  return data?.[Number(state.activeTooltipIndex)];
};
