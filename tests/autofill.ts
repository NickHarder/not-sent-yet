/**
 * Chrome's own autofill, set off through its developer tools with a made-up person, as if one of
 * its suggestions was picked. Used by the end-to-end tests and the store pictures.
 */
import type { CDPSession, Page } from "playwright";

/** The made-up person's address book entry. */
const PERSON = {
  NAME_FULL: "Jane Doe",
  EMAIL_ADDRESS: "jane.doe@example.com",
  PHONE_HOME_WHOLE_NUMBER: "+12025550143",
  ADDRESS_HOME_STREET_ADDRESS: "1 Main St",
  ADDRESS_HOME_LINE1: "1 Main St",
  ADDRESS_HOME_CITY: "Springfield",
  ADDRESS_HOME_ZIP: "62701",
  ADDRESS_HOME_STATE: "IL",
  ADDRESS_HOME_COUNTRY: "US",
  COMPANY_NAME: "Acme",
};

/** The made-up person's card: a number that no bank gives out. */
export const CARD = {
  number: "4111111111111111",
  name: "Jane Doe",
  expiryMonth: "12",
  expiryYear: "2030",
  cvc: "123",
};

/** Have Chrome fill the form a field is in, with the person's details or their card. */
export async function autofill(page: Page, selector: string, isCard = false): Promise<void> {
  await page.locator(selector).click();
  // Chrome takes a moment to learn what a form's fields are for.
  await page.waitForTimeout(700);
  const session: CDPSession = await page.context().newCDPSession(page);
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { node } = await session.send("DOM.describeNode", { nodeId });
  const fields = Object.entries(PERSON).map(([name, value]) => ({ name, value }));
  await session.send("Autofill.trigger", {
    fieldId: node.backendNodeId,
    ...(isCard ? { card: CARD } : { address: { fields } }),
  } as Parameters<typeof session.send<"Autofill.trigger">>[1]);
  await page.waitForTimeout(300);
  await session.detach();
}
