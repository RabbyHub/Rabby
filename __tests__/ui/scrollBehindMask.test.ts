import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { useScrollBehindMask } from '@/ui/views/Approval/components/Popup/useScrollBehindMask';

const Harness = () => {
  useScrollBehindMask();
  return null;
};

describe('useScrollBehindMask', () => {
  let root: Root;
  const scrollBy = jest.fn();
  const wheelOn = (selector: string) =>
    document
      .querySelector(selector)!
      .dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true }));

  beforeEach(() => {
    scrollBy.mockClear();
    document.body.innerHTML = `
      <div id="root"></div>
      <div class="approval-tx"></div>
      <div class="rabby-drawer-mask"></div>
      <div class="rabby-drawer-section"></div>`;
    (document.querySelector('.approval-tx') as any).scrollBy = scrollBy;
    root = createRoot(document.getElementById('root')!);
    act(() => root.render(React.createElement(Harness)));
  });
  afterEach(() => act(() => root.unmount()));

  it('scrolls the sign page for a wheel over the mask', () => {
    wheelOn('.rabby-drawer-mask');
    expect(scrollBy).toHaveBeenCalledWith({ top: 40 });
  });

  it('ignores a wheel over the popup itself', () => {
    wheelOn('.rabby-drawer-section');
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('stops after unmount', () => {
    act(() => root.unmount());
    wheelOn('.rabby-drawer-mask');
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
