/**
 * The "Your details" controls, shared by the settings page and the welcome page: a form to add an
 * email address and one to add a phone number, each with its list of saved ones, shown masked,
 * and a Remove button for each. What is saved goes to `chrome.storage.local`, which the service
 * worker turns into rules.
 */
import {
  maskedEmail,
  maskedPhone,
  SAVED_DETAILS_KEY,
  type SavedDetails,
  type SavedKind,
  savedDetailsFrom,
  withDetailAdded,
  withDetailRemoved,
} from "./core/saved-details.ts";

/** Thrown when a page lacks an element the controls draw into. */
class DetailsElementMissingError extends Error {
  override readonly name = "DetailsElementMissingError";
}

/** The page's element with this id, of the expected kind. */
function detailsElement<ElementKind extends HTMLElement>(
  elementId: string,
  elementKind: new () => ElementKind,
): ElementKind {
  const element = document.getElementById(elementId);
  if (!(element instanceof elementKind)) {
    throw new DetailsElementMissingError(`The page has no #${elementId}: rebuild the extension.`);
  }
  return element;
}

/** Each kind's words. */
const KIND_WORDS: Record<
  SavedKind,
  { readonly name: string; readonly masked: (value: string) => string }
> = {
  email: { name: "email address", masked: maskedEmail },
  phone: { name: "phone number", masked: maskedPhone },
};

/** Read the saved details. */
async function readDetails(): Promise<SavedDetails> {
  const stored = await chrome.storage.local.get(SAVED_DETAILS_KEY);
  return savedDetailsFrom(stored[SAVED_DETAILS_KEY]);
}

/**
 * Wire up the controls for the kinds whose elements are on the page: `<kind>-form`, `<kind>-input`
 * and `<kind>-list`, with one `details-said` status line.
 */
export function startDetailsForm(kinds: readonly SavedKind[]): void {
  const said = detailsElement("details-said", HTMLParagraphElement);
  const parts = kinds.map((kind) => ({
    kind,
    form: detailsElement(`${kind}-form`, HTMLFormElement),
    input: detailsElement(`${kind}-input`, HTMLInputElement),
    list: detailsElement(`${kind}-list`, HTMLUListElement),
  }));

  /** Save, then redraw. */
  async function save(details: SavedDetails, words: string): Promise<void> {
    await chrome.storage.local.set({ [SAVED_DETAILS_KEY]: details });
    said.textContent = words;
    await draw();
  }

  /** Draw every list from storage. */
  async function draw(): Promise<void> {
    const details = await readDetails();
    for (const { kind, list } of parts) {
      const saved = kind === "email" ? details.emails : details.phones;
      const { name, masked } = KIND_WORDS[kind];
      list.replaceChildren(
        ...saved.map((value) => {
          const item = document.createElement("li");
          const shown = document.createElement("span");
          shown.textContent = masked(value);
          const remove = document.createElement("button");
          remove.type = "button";
          remove.textContent = "Remove";
          remove.setAttribute("aria-label", `Remove the ${name} ${masked(value)}`);
          remove.addEventListener("click", () => {
            void readDetails().then((current) =>
              save(
                withDetailRemoved(current, kind, value),
                `Removed. It’s no longer held everywhere.`,
              ),
            );
          });
          item.append(shown, remove);
          return item;
        }),
      );
    }
  }

  for (const { kind, form, input } of parts) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void readDetails().then(async (current) => {
        const { details, problem } = withDetailAdded(current, kind, input.value);
        if (problem !== null) {
          said.textContent = problem;
          input.setAttribute("aria-invalid", "true");
          input.focus();
          return;
        }
        input.removeAttribute("aria-invalid");
        input.value = "";
        await save(
          details,
          `Saved. Your ${KIND_WORDS[kind].name} is now held from trackers on every page.`,
        );
      });
    });
  }
  void draw();
}
