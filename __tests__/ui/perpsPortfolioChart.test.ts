import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { PerpsPortfolioChart } from '@/ui/views/Perps/components/PerpsPortfolioChart';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/ui/utils', () => ({
  formatUsdValue: (value: number) => String(value),
}));

describe('perps portfolio sparkline', () => {
  let root: Root;
  let container: HTMLDivElement;
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });

  it('draws the area passed to the chart inside a fragment', () => {
    act(() =>
      root.render(
        createElement(PerpsPortfolioChart, {
          data: null,
          expanded: false,
          isEmpty: true,
          period: 'day',
          onPeriodChange: jest.fn(),
        })
      )
    );

    expect(container.querySelector('svg.recharts-surface')).not.toBeNull();
    expect(container.querySelector('.recharts-area')).not.toBeNull();
  });
});
