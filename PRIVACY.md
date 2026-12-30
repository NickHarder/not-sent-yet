# Privacy Policy — Not Sent Yet

**Last updated:** December 2026

**Nothing leaves your browser.** Not Sent Yet runs entirely locally in Chrome to stop websites from sending what you type in forms to trackers before you submit, and to empty hidden fields that Chrome autofills out of sight.

## Data Collection, Analytics, and Accounts

- **No accounts:** Not Sent Yet does not require or support user accounts.
- **No analytics or telemetry:** Not Sent Yet collects zero usage analytics, crash reports, or tracking metrics.
- **No network requests or data sharing:** Not Sent Yet makes zero network requests of its own, runs no remote code, operates no remote server, and never transmits, shares, or sells your personal data, form inputs, or browsing history to the developer or any third party.

## Permissions and What Not Sent Yet Reads

- **Content scripts and `<all_urls>` host permissions (`scripting`, `activeTab`):** On pages you visit, Not Sent Yet watches values typed or autofilled into form inputs (text, email, phone, password, search, textareas, and rich-text editors) and inspects outgoing page requests locally so it can hold requests carrying pre-submission form data to known trackers (or to any third-party site for passwords or in stricter mode) until you submit. When Chrome autofills a form, it also checks field visibility and empties hidden fields before page scripts receive them.
- **`declarativeNetRequest`:** Creates local Chrome session rules per tab to hold requests carrying typed values (raw, encoded, or hashed) to trackers and pause session recorders until form submission or tab close, plus local rules for any details you optionally save in Settings.

## Local Storage (`chrome.storage`) and Memory

Everything Not Sent Yet holds stays strictly inside your browser (never synced off-device):

- **Typed form values (memory only, never persisted):** Values you type are held strictly in tab memory and in Chrome's in-memory `declarativeNetRequest` session rules. They are cleared immediately when you submit the form, navigate away, close the tab, or restart Chrome, and are never written to disk storage.
- **Emptied hidden-field values (page memory only):** Kept strictly in that frame's memory so **"Put back"** can restore them if needed, and discarded as soon as you leave the page.
- **`chrome.storage.session` (in memory only):** Holds per-tab state until the tab closes, including the summary of what was held or emptied (detail category such as "email address", tracker name, and timestamp—never the typed value itself).
- **`chrome.storage.local`:** Stores your settings, paused sites, and total count of held sends. If you explicitly add an email address or phone number under **"Your details"** in Settings, it is stored locally in `chrome.storage.local` (never synced) and used to create local `declarativeNetRequest` rules blocking trackers from exfiltrating it; saved details are never exposed to visited pages.

## Deleting Your Data

- Click **"Forget the count"** in Settings to reset the held-send counter to zero.
- Click **"Remove"** next to any saved detail in Settings to delete it and its local blocking rules.
- Uninstalling Not Sent Yet from Chrome permanently deletes all locally stored settings and rules.

## Contact

If you have privacy questions or want to report an issue, email **me@nickharder.dev** or open an issue at <https://github.com/NickHarder/not-sent-yet/issues>.
