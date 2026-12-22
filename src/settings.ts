/**
 * The settings page: the main switch, stricter mode, the page note, hidden fields, your saved details, the
 * paused sites with a way to resume each, and the lifetime count with a way to forget it.
 */
import {
  SETTINGS_KEY,
  type Settings,
  settingsFrom,
  TOTAL_KEY,
  totalFrom,
  withSitePaused,
} from "./core/settings.ts";
import { totalWords } from "./core/wording.ts";
import { startDetailsForm } from "./details-form.ts";

/** Thrown when the page lacks an element its script draws into. */
class SettingsElementMissingError extends Error {
  override readonly name = "SettingsElementMissingError";
}

/** Return the page's element with this id, of the expected kind. */
function pageElement<ElementKind extends HTMLElement>(
  elementId: string,
  elementKind: new () => ElementKind,
): ElementKind {
  const element = document.getElementById(elementId);
  if (!(element instanceof elementKind)) {
    throw new SettingsElementMissingError(
      `settings.html has no #${elementId}: rebuild the extension.`,
    );
  }
  return element;
}

const onSwitch = pageElement("on-switch", HTMLButtonElement);
const strictSwitch = pageElement("strict-switch", HTMLButtonElement);
const noteSwitch = pageElement("note-switch", HTMLButtonElement);
const hiddenSwitch = pageElement("hidden-switch", HTMLButtonElement);
const noPaused = pageElement("no-paused", HTMLParagraphElement);
const pausedList = pageElement("paused-list", HTMLUListElement);
const totalLine = pageElement("total-words", HTMLParagraphElement);
const forgetButton = pageElement("forget", HTMLButtonElement);
const saidLine = pageElement("said", HTMLParagraphElement);

/** Show a switch's state in its words and its `aria-checked`. */
function showSwitch(control: HTMLButtonElement, isOn: boolean): void {
  control.setAttribute("aria-checked", isOn ? "true" : "false");
  control.textContent = isOn ? "On" : "Off";
}

/** Save the settings and redraw. */
async function save(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  await draw();
}

/** Read storage and draw the page. */
async function draw(): Promise<void> {
  const stored = await chrome.storage.local.get([SETTINGS_KEY, TOTAL_KEY]);
  const settings = settingsFrom(stored[SETTINGS_KEY]);
  showSwitch(onSwitch, settings.isOn);
  showSwitch(strictSwitch, settings.isStrict);
  showSwitch(noteSwitch, settings.showsPageNote);
  showSwitch(hiddenSwitch, settings.emptiesHiddenFields);
  hiddenSwitch.onclick = () =>
    void save({ ...settings, emptiesHiddenFields: !settings.emptiesHiddenFields });
  onSwitch.onclick = () => void save({ ...settings, isOn: !settings.isOn });
  strictSwitch.onclick = () => void save({ ...settings, isStrict: !settings.isStrict });
  noteSwitch.onclick = () => void save({ ...settings, showsPageNote: !settings.showsPageNote });
  noPaused.hidden = settings.pausedSites.length > 0;
  pausedList.replaceChildren(
    ...settings.pausedSites.map((site) => {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = site;
      const resume = document.createElement("button");
      resume.type = "button";
      resume.textContent = "Resume";
      resume.setAttribute("aria-label", `Resume holding on ${site}`);
      resume.onclick = () => {
        saidLine.textContent = `Holding again on ${site}.`;
        void save(withSitePaused(settings, site, false));
      };
      item.append(name, resume);
      return item;
    }),
  );
  totalLine.textContent = totalWords(totalFrom(stored[TOTAL_KEY]));
}

forgetButton.addEventListener("click", () => {
  void chrome.storage.local.set({ [TOTAL_KEY]: 0 }).then(() => {
    saidLine.textContent = "The count is back to zero.";
    return draw();
  });
});

void draw();
startDetailsForm(["email", "phone"]);
