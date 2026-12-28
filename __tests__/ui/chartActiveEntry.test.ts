import type { MouseHandlerDataParam } from 'recharts';
import { getActiveChartEntry } from '@/ui/utils/chart';

const data = [{ value: 1 }, { value: 2 }, { value: 3 }];

const pointer = (
  state: Partial<MouseHandlerDataParam>
): MouseHandlerDataParam => ({
  activeTooltipIndex: undefined,
  activeIndex: undefined,
  isTooltipActive: false,
  activeLabel: undefined,
  activeDataKey: undefined,
  activeCoordinate: undefined,
  ...state,
});

describe('getActiveChartEntry', () => {
  it('returns the data entry under the pointer', () => {
    expect(
      getActiveChartEntry(
        pointer({ isTooltipActive: true, activeTooltipIndex: '2' }),
        data
      )
    ).toBe(data[2]);
  });

  it('returns nothing once the pointer leaves the plot area', () => {
    expect(
      getActiveChartEntry(
        pointer({ isTooltipActive: false, activeTooltipIndex: '1' }),
        data
      )
    ).toBeUndefined();
  });

  it('does not report the first entry when no index is active', () => {
    expect(
      getActiveChartEntry(
        pointer({ isTooltipActive: true, activeTooltipIndex: null }),
        data
      )
    ).toBeUndefined();
  });

  it('returns nothing before the chart has data', () => {
    expect(
      getActiveChartEntry(
        pointer({ isTooltipActive: true, activeTooltipIndex: '0' }),
        undefined
      )
    ).toBeUndefined();
  });
});
