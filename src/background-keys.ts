/**
 * Where a tab's state is kept in `chrome.storage.session`, shared by the service worker, which
 * writes it, and the popup.
 */

/** Where a tab's state is kept. */
export function tabStateKey(tabId: number): string {
  return `tab:${tabId}`;
}

/** Where the popup keeps how many of a tab's network-rule holds the total already counts. */
export function countedKey(tabId: number): string {
  return `counted:${tabId}`;
}
