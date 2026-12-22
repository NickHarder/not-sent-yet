# Not Sent Yet

A Chrome extension that keeps what you type in forms from trackers until you press Submit.
Nothing leaves your browser.

Thousands of sites send the email you type into a sign-up box to data brokers, ad pixels and
session recorders before you press anything. The Leaky Forms study (USENIX Security 2022) found it
on 2,950 of the top 100,000 sites seen from the US, and passwords on 52. Not Sent Yet holds those
sends while you type, lets them go once you submit, and leaves the rest of the site alone.

Part of the same family as No Sale, Plainlink, Plot Armor, Stand-In, Same Size and Pen Name: one
quiet change, made on your device.

## What it does

- While a form has typing you haven't submitted, any request to a known tracker that carries what
  you typed is held: as typed, encoded (in an address, as Base64, hex and a few rarer ways), or hashed (MD5, SHA-1, SHA-256 of emails,
  phone numbers and names, in hex or Base64). Passwords are held from every other site, listed or not.
- That includes sends that go round about: through a tracker's own frame, through the site's own
  address when they have the shape of Google's, Meta's, Adobe's or Snowplow's, and from background
  workers, whose uploads to trackers wait once your typing was passed to one.
- Rich text editors and fields in closed shadow roots are watched like any other field.
- Session recorders (Hotjar, FullStory, Microsoft Clarity and others) are paused on that tab until
  you submit.
- Press Submit, Enter or a sending button, and the form's hold lifts: the site works as usual.
  Close the tab instead, and what you typed never left.
- Save your email addresses and phone numbers in Settings, and they are held from trackers on
  every page, even when a site already knows them and you type nothing, which is how ad platforms'
  "advanced matching" works. Sign-in and payment services (Google, Microsoft and Apple accounts,
  Auth0, Okta, Stripe, PayPal and others) and the site itself always get them. Other sites get
  them too, and the popup notes it.
- A small note on the page the first time it holds something ("Not sent yet: your email address
  was kept from Meta."), which you can turn off.
- The toolbar popup says what it held on this page and from whom, pauses the current site, turns
  on the stricter mode (hold from every other site, listed or not) and counts the sends held.
- Settings list paused sites and the stricter mode. The welcome and privacy pages say what it
  does and doesn't do.

It doesn't block trackers outright (that's your ad blocker's job), and it doesn't read pages you
don't type on.

## How it works

| Layer | What it does |
|---|---|
| `src/content-script.ts` | Isolated world, every frame. Watches typing, fills and submits, and sends each field's value to the service worker. A page where nothing is typed or held sends nothing, except that a frame other windows talk to asks once, before a send to a tracker, whether anything is typed in the tab. |
| `src/background.ts` | Turns each tab's typed values into `declarativeNetRequest` session rules for that tab: one per address pattern of each value, plus rules pausing recorders. Lifts a form's rules on submit; forgets a tab when it closes or navigates. What a rule stands for is written in its id. |
| `src/page/guard.ts` | Main world, registered with `chrome.scripting`. Wraps `fetch`, `fetchLater`, XHR, `sendBeacon`, WebSocket, forms posted into frames and `src` setters to stop sends whose bodies carry what you typed, which network rules can't see. Requests that couldn't be held pass untouched. It has a worker's uploads to trackers paused before typing reaches it, and in a frame that other windows talk to, asks whether a send carries what is typed in another frame; that frame answers yes or no, never with the typing. |
| `src/page/guard-channel.ts` | The private line between those two worlds: a random event name agreed before any page script runs, so a page can't forge a hold or switch the guard off. |
| `savedDetailRules` in `src/core/network-rules.ts` | Saved details become Chrome network rules for every tab: a hold from listed trackers, and a lower-priority allow rule that only notes sends to other sites for the popup. Saved details are never given to the page. |
| `src/core/` | Pure rules: disguises, hashes, tracker list, which send to hold, the popup's words. No `chrome`, no DOM. |

## Build and try it

```bash
npm ci
npm run build       # dist/: load it at chrome://extensions with Developer mode, "Load unpacked"
npm run typecheck && npm run lint && npm test
npm run e2e         # build, then the extension in Chromium on a made-up shop's sign-up form
npm run package     # not-sent-yet-<version>.zip for the Chrome Web Store
node tools/make-icons.ts            # redraw the PNG icons from src/icons/*.svg
node tools/make-store-images.ts     # store/images/, after npm run build
node tools/make-promo-videos.ts     # store/*.mp4, after npm run build (needs ffmpeg)
```

## What gets past it

- A site that passes your typing on from its own server, or through an address of its own that
  doesn't look like a known tracker's. No extension can see what a server does.
- A disguise the site made up, such as its own encryption, or letters sent one at a time.
- The hash of a half-typed email address, which identifies no one. Hashes are held once it is whole.
- A worker that sends to a site not on the tracker list, passwords and the stricter setting
  included, when the typing is in the body. Addresses are still held.
- What a tracker's frame was told, if it sends it in the last moment as the page closes.
- Changes to a document that was already written when you started typing in it.

## Not built yet

- A Firefox build (it has `webRequest` blocking, which would also see request bodies).
- A reviewed, regularly updated tracker list shipped as a signed file, shared with Checkout Snitch.
