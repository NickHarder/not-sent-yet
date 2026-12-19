/**
 * Where the service worker keeps each tab's state in `chrome.storage.session`, shared with the
 * popup, which reads it.
 */

/** Where a tab's state is kept. */
export function tabStateKey(tabId: number): string {
  return `tab:${tabId}`;
}
