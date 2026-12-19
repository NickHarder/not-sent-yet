/**
 * Where the service worker keeps each tab's state in `chrome.storage.session`, shared with the
 * popup, which reads it.
 */

/** Where a tab's state is kept. */
export function tabStateKey(tabId: number): string {
  return `tab:${tabId}`;
}

/**
 * Where the service worker keeps what each saved-detail rule stands for, in
 * `chrome.storage.local`, for the popup. Words only, never a detail.
 */
export const SAVED_MEANINGS_KEY = "savedRuleMeanings";
