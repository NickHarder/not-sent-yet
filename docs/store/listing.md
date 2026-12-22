# Not Sent Yet: Chrome Web Store listing

## Name

Not Sent Yet

## Summary (97 characters; the manifest's description)

Keeps what you type in forms from trackers until you press Submit. Nothing leaves your browser.

## Description

Keeps what you type in forms from trackers until you press Submit.

Many sites send the email you type into a sign-up box to data brokers, ad pixels and session
recorders before you press anything. A 2022 study of the top 100,000 sites (Leaky Forms, USENIX
Security) found it on 2,950 of them, and passwords on 52. Not Sent Yet holds those sends.

- Holds sends to known trackers that carry what you've typed, whether as typed, encoded or hashed.
- Holds your password from every other site, listed or not.
- Catches roundabout sends too: through a tracker's own frame, a background script, or Google's
  and Meta's tags routed through the site's own address.
- Empties the hidden fields a page has Chrome fill in along with the ones you see, such as your
  phone number or address, and tells you. If the page shows the field later, it is filled in again.
  Sign-in fields are left alone.
- Pauses session recorders on the page while a form has typing you haven't sent.
- Lets everything go the moment you press Submit, so the site works as usual. Close the tab
  instead, and it never left.
- Save your email or phone number to hold it on every page, even where you're signed in and
  type nothing. Sign-in and payment services, and the site itself, still get it.
- Shows what it held and from whom, in a short note on the page and in the toolbar popup.
- Pause any site in one click. It takes effect at once, and your typing stays.
- Hold from every other site, not only trackers, with the stricter setting.

What it can't stop: a site can pass your typing on from its own server, where no extension can see
it, or scramble it with its own encryption. Use it beside your ad blocker.

It has no server, makes no network requests of its own and keeps
what you type only in the browser's memory until the tab closes. Nothing leaves your browser.

## Category

Privacy & Security.

## Single purpose

Keeps what a person puts into a form, by typing or by autofill, from going where they don't know it
goes before they submit it: to third parties, or into fields the page hides from them.

## Permission justifications

- **Host permission on all sites** and the **content script**: forms that leak are on any site, so
  Not Sent Yet watches typing in form fields on every page to know what to hold. It reads only the
  fields and text editors a person types or fills in (and
  whether each field Chrome filled in can be seen, to empty the ones that can't), and keeps those values in memory only.
- **declarativeNetRequest**: adds rules for the current tab only, while a form has unsent typing,
  that block requests carrying what was typed to trackers, and that pause session recorders. The
  rules are removed when the form is submitted or the tab is closed. For email addresses and
  phone numbers the person saves, it adds rules for every tab that block requests carrying them to
  trackers, and note (without blocking) requests carrying them to other sites, to show in the popup.
- **scripting**: registers the small script that runs in the page itself to stop sends whose
  bodies carry what was typed (fetch, beacons, WebSockets, forms posted into hidden frames), which network rules can't see, or that
  hand it to a background script or another frame to send; and
  unregisters it on sites the person pauses.
- **storage**: keeps the settings (on or off, paused sites, stricter mode, page note), the email
  addresses and phone numbers the person chooses to save, and the count of sends held, in local
  storage in the browser, never synced; and, in session storage until the tab closes or the browser
  quits, the list of what was held on each tab (the kind of detail and the company, never the typing).
- **activeTab**: lets the toolbar popup read which of its rules matched on the current tab, to say
  what it held there.

## Remote code

No. Every script and the tracker list are in the package.

## Data usage (privacy practices tab)

Chrome asks for what an extension handles, even when it stays in the browser. Tick these six:

- **Personally identifiable information**: names, addresses, email addresses and phone numbers typed
  or filled into forms, and any email address or phone number the person saves in Settings.
- **Authentication information**: passwords typed or filled in.
- **Financial and payment information**: a card number typed into a watched text field, or
  card details that Chrome filled into a hidden one.
- **Personal communications**: messages typed into text boxes and text editors.
- **User activity**: typing in form fields, and pressing Submit.
- **Website content**: the requests a page makes, read to find what was typed in them.

Leave the rest unticked: health information, location and web history. It doesn't look for them.

None of it is sent anywhere. What is typed stays in the browser's memory until the form is submitted
or the page closes. Only details the person saves are stored, in this browser.

- Certify: not sold to third parties; not used or transferred for purposes unrelated to the single
  purpose; not used for creditworthiness or lending.

## Privacy policy URL

https://nickharder.github.io/plot-armor-site/not-sent-yet/privacy.html (a copy of
`src/privacy.html`, to be placed in the plot-armor-site repository with a "Not Sent Yet" section
on `support.html`).

## Images and video

Made from the built extension on the made-up shop in `tests/demo-page.ts`, in the family's frames
(`tools/store-frames.ts`, shared with the other extensions), by `node tools/make-store-images.ts`
and `node tools/make-promo-videos.ts` after `npm run build`:

| File | What it shows |
|---|---|
| `store/images/screenshot-1-effect.png` | "Type freely. Send when you mean it." The shop's sign-up form with the page note. |
| `store/images/screenshot-2-before-after.png` | "Stop the sends before you submit." What each tracker received without and with Not Sent Yet, from a real run. |
| `store/images/screenshot-3-popup.png` | "See what it held, and from whom." The popup’s list and its two switches. |
| `store/images/screenshot-4-hidden-fields.png` | "Empty the fields you can’t see." A made-up prize draw whose hidden fields Chrome's own autofill filled in, with the real note and its Put back button. |
| `store/images/screenshot-5-privacy.png` | "Nothing leaves your browser." Four short facts beside the icon. |
| `store/images/promo-tile-440x280.png` | Small promo tile: icon and name, full bleed in ochre. |
| `store/images/marquee-tile-1400x560.png` | Marquee tile, in ochre: icon, name, "An extension by Nick Harder" and the popup's list. |
| `store/promo-trailer.mp4` | 30 seconds, 1920x1080, with music in A major, for the listing's YouTube video: an email is typed in a form with one box ("You type your email. You haven't pressed Submit."); a line reaches Meta, then TikTok ("Some sites have already passed it on."); the blade cuts the lines and the real page note shows ("Not Sent Yet holds it back."); Submit is pressed and the form goes through ("It goes when you press Submit."); the end card. Meta and TikTok are among the companies the Leaky Forms study saw receiving emails before Submit. |
| `store/promo-video.mp4` | 15 seconds, 1280x720, with music, for X and LinkedIn: the same story in three lines ("You haven't pressed Submit. They have your email.", "Not Sent Yet holds it until you press Submit."), and the end card. |
| `store/promo-short.mp4` | The same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok. |

The captions are drafts for the owner's review.
