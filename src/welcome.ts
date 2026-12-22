/**
 * The welcome page: a pretend form with a pretend tracker, run through the same matching as real
 * pages so a person sees a hold within seconds, and the optional step of saving an email address so
 * it is held on every page. Nothing typed here is kept or sent.
 */
import { looksLikeEmail } from "./core/disguises.ts";
import { TypedMemory } from "./core/typed-memory.ts";
import { startDetailsForm } from "./details-form.ts";

/** The key of the pretend form and its one field. */
const TRY_KEY = "try";

/** Start the pretend form. */
function startTryForm(): void {
  const form = document.getElementById("try-form");
  const input = document.getElementById("try-input");
  const said = document.getElementById("try-said");
  if (!(form instanceof HTMLFormElement && input instanceof HTMLInputElement) || said === null) {
    return;
  }
  const memory = new TypedMemory();
  input.addEventListener("input", () => {
    memory.remember(TRY_KEY, TRY_KEY, "email", input.value);
    const isHeld = memory.findIn([JSON.stringify({ email: input.value })]) !== null;
    if (isHeld && looksLikeEmail(input.value)) {
      said.textContent = "Held. The tracker asked for your email and got nothing.";
    } else {
      said.textContent = isHeld ? "Holding what you type." : "Type an email address.";
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (memory.isHolding) {
      memory.release(TRY_KEY);
      said.textContent = "You pressed Submit, so on a real site it goes now.";
    }
  });
}

startTryForm();
startDetailsForm(["email"]);
