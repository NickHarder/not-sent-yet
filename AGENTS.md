# Not Sent Yet: instructions for coding agents

Read `README.md` first. Before a commit: `npm run typecheck && npm run lint && npm test`, and
`npm run e2e` when anything under `src/page/`, `src/background.ts`, `src/content-script.ts` or the
manifest changes.

- Strict TypeScript, Biome, `.ts` suffixes on relative imports. Names say what the thing is; a doc
  comment on every module, class, function and exported constant.
- Test first under `tests/` with vitest. Never weaken a test to make it pass.
- `src/core/` is pure: no `chrome`, no DOM, no network.
- Typed values live only in memory and in the tab's session rules, never in `chrome.storage.session`, `chrome.storage.local`,
  never in a log, never in the held list (which keeps the kind of detail, not the value). The e2e
  test checks this; keep it. Saved details (the emails and phone numbers a person adds in
  Settings) are the one exception: kept in `chrome.storage.local` under `savedDetails` only, never
  synced, never given to the page's own world, and only ever held from trackers (sign-in and
  payment services in `SIGN_IN_AND_PAYMENT_DOMAINS` are always let through).
- The page is hostile: the main-world guard keeps the original functions it needs, and talks to the
  content script only over a random event name agreed before any page script runs
  (`src/page/guard-channel.ts`), never over anything the page could send or hear.
- A value too short or common to be telling (`isWholeValue`) is held only as a whole value, never
  as part of a longer word: a wrong hold breaks a site or tells the person something untrue.
- Fail open: if anything goes wrong, the site must still work. Hold only sends that carry what the
  person typed, or recorders while a form has unsent typing.
- Nothing leaves the browser: no `fetch` of our own, no remote code, no analytics. A new permission
  needs the owner's say and a line in `docs/store/listing.md`.
- Wording follows the family's brand guide: "your browser", one-line popup instructions, no
  exclamation marks, no "AI", "powerful", "seamless" or "simply" in the extension's own words.
- Conventional Commits. Work on a branch and open a pull request; never push to `main`.
