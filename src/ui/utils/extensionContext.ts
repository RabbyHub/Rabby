import browser from 'webextension-polyfill';

// A page outlives its extension context when Rabby is updated, reloaded or
// disabled while the page stays open. Chrome then clears `runtime.id`, and
// some browsers drop `runtime` altogether.
export const isExtensionContextInvalidated = () => {
  try {
    return !browser.runtime?.id;
  } catch {
    return true;
  }
};

/**
 * Asks the browser to reload Rabby. Returns false, instead of throwing, when
 * this page has lost its extension context (RABBY-5N1): no reload can work
 * from such a page, so the user has to close it and open Rabby again. Any
 * other failure is rethrown.
 */
export const reloadExtension = () => {
  if (isExtensionContextInvalidated()) return false;
  try {
    browser.runtime.reload();
    return true;
  } catch (e) {
    if (
      isExtensionContextInvalidated() ||
      /Extension context invalidated/i.test((e as Error)?.message ?? '')
    ) {
      return false;
    }
    throw e;
  }
};
