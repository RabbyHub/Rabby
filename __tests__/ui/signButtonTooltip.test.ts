import { SLOT_CLASS_NAMES } from '@/ui/style/antdTheme';
import { getSignButtonTooltipProps } from '@/ui/views/Approval/components/tooltipAlign';

test('the disabled reason moves with the sign button row when alerts appear below it', () => {
  const row = document.createElement('div');
  const trigger = document.createElement('div');
  row.append(trigger);

  const tooltip = getSignButtonTooltipProps(true);
  expect(tooltip.getPopupContainer?.(trigger)).toBe(row);
});

test('the disabled reason stays outside the clipping body of a Safe drawer', () => {
  const drawer = document.createElement('div');
  drawer.className = 'gnosis-footer-bar';
  const wrapper = document.createElement('div');
  wrapper.className = SLOT_CLASS_NAMES.drawer.wrapper;
  const body = document.createElement('div');
  const trigger = document.createElement('div');
  drawer.append(wrapper);
  wrapper.append(body);
  body.append(trigger);

  const tooltip = getSignButtonTooltipProps(true);
  expect(tooltip.getPopupContainer?.(trigger)).toBe(wrapper);
  expect(tooltip.align?.dynamicInset).toBe(false);
});

test('hover tooltips keep their default popup container', () => {
  expect(getSignButtonTooltipProps().getPopupContainer).toBeUndefined();
});
