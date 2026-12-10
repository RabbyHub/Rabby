/**
 * `getPopupContainer` for a tooltip inside an inner scroll container: a
 * drawer body, the sign page body, a scrolling list.
 *
 * antd mounts popups in `document.body`. From there it realigns them only
 * after each scroll event, a frame late, and the scroll container does not
 * clip them, so the tooltip trails its trigger and shows over the header once
 * the trigger scrolls out of view. Mounted in the trigger's parent, it scrolls
 * with the trigger and is clipped with it.
 *
 * That needs a positioned element between the parent and the scroll
 * container. Without one the popup is still placed outside the scroll
 * container, and this changes nothing.
 */
export const getParentPopupContainer = (node: HTMLElement) =>
  node.parentElement ?? document.body;
