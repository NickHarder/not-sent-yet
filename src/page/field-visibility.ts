/**
 * Whether the person can see a field, or scroll to it. The ways of hiding one that Chrome's
 * autofill fills all the same: opacity, no size, off the page, cut off by an element around it,
 * clipped away, or covered. When in doubt a field counts as seen, so nothing of the person's is
 * emptied by mistake.
 */

/** A part of the page, in the window's coordinates. */
interface Area {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** No part at all. */
const NOWHERE: Area = { left: 0, top: 0, right: 0, bottom: 0 };

/** Fewest pixels a field shows of itself, across and down, to be seen. */
const FEWEST_PIXELS = 4;

/** An element less opaque than this can't be made out. */
const LEAST_OPACITY = 0.1;

/** A field further aside than this many windows isn't one the person would scroll to. */
const MOST_WINDOWS_ASIDE = 2;

/** The part two areas share. */
function shared(one: Area, other: Area): Area {
  return {
    left: Math.max(one.left, other.left),
    top: Math.max(one.top, other.top),
    right: Math.min(one.right, other.right),
    bottom: Math.min(one.bottom, other.bottom),
  };
}

/** Whether an area is too small to be seen. */
function isTiny({ left, top, right, bottom }: Area): boolean {
  return right - left < FEWEST_PIXELS || bottom - top < FEWEST_PIXELS;
}

/** A CSS length or percentage in pixels, of a side this long; zero when it is anything else. */
function pixelsOf(length: string, side: number): number {
  const amount = Number.parseFloat(length);
  if (Number.isNaN(amount)) {
    return 0;
  }
  return length.endsWith("%") ? (amount / 100) * side : amount;
}

/** What a `clip-path` or an old `clip` leaves of an element; all of it for shapes not known. */
function clippedTo(area: Area, style: CSSStyleDeclaration): Area {
  const width = area.right - area.left;
  const height = area.bottom - area.top;
  const isPositioned = style.position === "absolute" || style.position === "fixed";
  const oldClip = isPositioned ? /^rect\((.+)\)$/.exec(style.clip)?.[1] : undefined;
  if (oldClip !== undefined) {
    const [top = "", right = "", bottom = "", left = ""] = oldClip.split(/[\s,]+/);
    return shared(area, {
      left: area.left + pixelsOf(left, width),
      top: area.top + pixelsOf(top, height),
      right: right === "auto" ? area.right : area.left + pixelsOf(right, width),
      bottom: bottom === "auto" ? area.bottom : area.top + pixelsOf(bottom, height),
    });
  }
  const [, shape, inside = ""] = /^(\w+)\((.*)\)/.exec(style.clipPath) ?? [];
  if (shape === "inset") {
    const [top = "0", right = top, bottom = top, left = right] = (inside.split(" round ")[0] ?? "")
      .trim()
      .split(/\s+/);
    return {
      left: area.left + pixelsOf(left, width),
      top: area.top + pixelsOf(top, height),
      right: area.right - pixelsOf(right, width),
      bottom: area.bottom - pixelsOf(bottom, height),
    };
  }
  if (shape === "circle" || shape === "ellipse") {
    const radius = Number.parseFloat(inside);
    const isGone = inside.trim().startsWith(`${radius}%`) ? radius < 1 : radius < FEWEST_PIXELS / 2;
    return isGone ? NOWHERE : area;
  }
  if (shape === "polygon") {
    const points = inside
      .replace(/^(nonzero|evenodd)\s*,/, "")
      .split(",")
      .map((point) => point.trim().split(/\s+/));
    const across = points.map(([x = ""]) => area.left + pixelsOf(x, width));
    const down = points.map(([, y = ""]) => area.top + pixelsOf(y, height));
    return {
      left: Math.min(...across),
      top: Math.min(...down),
      right: Math.max(...across),
      bottom: Math.max(...down),
    };
  }
  return area;
}

/** The element around another, out of a shadow root or a slot too. */
function around(element: Element): Element | null {
  const parent = element.assignedSlot ?? element.parentNode;
  return parent instanceof ShadowRoot ? parent.host : parent instanceof Element ? parent : null;
}

/** Whether an element paints over all of what is under it. */
function isSolid(element: Element): boolean {
  const style = getComputedStyle(element);
  if (Number(style.opacity) < 0.9) {
    return false;
  }
  if (style.backgroundImage !== "none" || element instanceof HTMLImageElement) {
    return true;
  }
  const [, , , alpha = "1"] = style.backgroundColor.match(/[\d.]+/g) ?? [];
  return style.backgroundColor.startsWith("rgb") && Number(alpha) >= 0.9;
}

/** Whether an element stays put as the page scrolls, as a header does, so it only covers for now. */
function isPinned(element: Element): boolean {
  for (let at: Element | null = element; at !== null; at = around(at)) {
    if (/fixed|sticky/.test(getComputedStyle(at).position)) {
      return true;
    }
  }
  return false;
}

/** Whether something solid, that has nothing to do with the field, lies over all of it. */
function isCovered(field: Element, area: Area): boolean {
  const root = field.getRootNode() as Document | ShadowRoot;
  const seen = shared(area, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  if (isTiny(seen)) {
    // Not in the window now: nothing can be told.
    return false;
  }
  const labels = field instanceof HTMLInputElement ? [...(field.labels ?? [])] : [];
  const at = (from: number, to: number, share: number): number => from + (to - from) * share;
  return [0.1, 0.5, 0.9].every((across) =>
    [0.25, 0.75].every((down) => {
      const stack = root.elementsFromPoint(
        at(seen.left, seen.right, across),
        at(seen.top, seen.bottom, down),
      );
      const depth = stack.indexOf(field);
      // Not there at all: it lets clicks through, so nothing can be told.
      return stack
        .slice(0, Math.max(0, depth))
        .some(
          (over) =>
            !labels.some((label) => label.contains(over)) &&
            !isPage(over) &&
            isSolid(over) &&
            !isPinned(over),
        );
    }),
  );
}

/** Whether an element is the page itself, whose background lies under everything. */
function isPage(element: Element): boolean {
  return element === document.body || element === document.documentElement;
}

/** How opaque an element is, by its `opacity` and its `filter`. */
function opacityOf(style: CSSStyleDeclaration): number {
  const filtered = /opacity\(([\d.]+)\)/.exec(style.filter)?.[1];
  return Number(style.opacity) * Number(filtered ?? 1);
}

/** Whether an `overflow` cuts off what lies outside, with no way for the person to scroll there. */
function isLocked(overflow: string): boolean {
  return /hidden|clip/.test(overflow);
}

/** Whether an area lies before the start of a box that scrolls, or far aside in it. */
function isOutOfReach(area: Area, scroller: Element, style: CSSStyleDeclaration): boolean {
  const box = scroller.getBoundingClientRect();
  const isReversed = style.display.includes("flex") ? style.flexDirection : "";
  const startsLeft = style.direction !== "rtl" && isReversed !== "row-reverse";
  const startsOnTop = isReversed !== "column-reverse";
  return (
    area.left - box.right > MOST_WINDOWS_ASIDE * innerWidth ||
    (startsLeft && area.right - box.left + scroller.scrollLeft < FEWEST_PIXELS) ||
    (startsOnTop && area.bottom - box.top + scroller.scrollTop < FEWEST_PIXELS)
  );
}

/** The part of the page the person can get to, in the window's coordinates. */
function reachablePage(): Area {
  const page = document.scrollingElement ?? document.documentElement;
  const { scrollLeft, scrollTop } = page;
  const ofRoot = getComputedStyle(document.documentElement);
  // The page takes its scrolling from the body when the root says nothing.
  const says =
    ofRoot.overflowX === "visible" && document.body !== null
      ? getComputedStyle(document.body)
      : ofRoot;
  const aside = Math.min(page.scrollWidth - innerWidth, MOST_WINDOWS_ASIDE * innerWidth);
  const isLeftward = ofRoot.direction === "rtl" || says.direction === "rtl";
  const across = isLocked(says.overflowX)
    ? { left: 0, right: innerWidth }
    : isLeftward
      ? { left: -aside - scrollLeft, right: innerWidth - scrollLeft }
      : { left: -scrollLeft, right: innerWidth + aside - scrollLeft };
  const down = isLocked(says.overflowY)
    ? { top: 0, bottom: innerHeight }
    : { top: -scrollTop, bottom: Math.max(page.scrollHeight, innerHeight) - scrollTop };
  return { ...across, ...down };
}

/** Whether the person can see a field now, or could by scrolling. */
export function canBeSeen(field: Element): boolean {
  if (!field.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: false })) {
    return false;
  }
  let area: Area = field.getBoundingClientRect();
  if (isTiny(area)) {
    return false;
  }
  let opacity = 1;
  // An element placed by itself is only cut off by those from the one it is placed in on.
  let placedAs = "static";
  let isScrolledInto = false;
  for (let element: Element | null = field; element !== null; element = around(element)) {
    const style = getComputedStyle(element);
    opacity *= opacityOf(style);
    const holdsPlaced = style.transform !== "none" || style.filter !== "none";
    const isPlacedElsewhere =
      element !== field &&
      ((placedAs === "absolute" && style.position === "static" && !holdsPlaced) ||
        (placedAs === "fixed" && !holdsPlaced));
    if (!isPlacedElsewhere) {
      const isBox = !/^(inline|contents)$/.test(style.display);
      if (element !== field && !isPage(element) && isBox) {
        const box = element.getBoundingClientRect();
        const cutsAcross = isLocked(style.overflowX);
        const cutsDown = isLocked(style.overflowY);
        area = shared(area, {
          left: cutsAcross ? box.left : Number.NEGATIVE_INFINITY,
          right: cutsAcross ? box.right : Number.POSITIVE_INFINITY,
          top: cutsDown ? box.top : Number.NEGATIVE_INFINITY,
          bottom: cutsDown ? box.bottom : Number.POSITIVE_INFINITY,
        });
        if (/auto|scroll/.test(`${style.overflowX} ${style.overflowY}`)) {
          // It can be scrolled into view, unless it lies where scrolling never gets.
          if (isTiny(area) || isOutOfReach(area, element, style)) {
            return false;
          }
          area = box;
          isScrolledInto = true;
        }
      }
      if (style.clipPath !== "none" || style.clip !== "auto") {
        area = shared(area, clippedTo(element.getBoundingClientRect(), style));
      }
      if (isTiny(area)) {
        return false;
      }
      placedAs = style.position;
    }
  }
  if (opacity < LEAST_OPACITY) {
    return false;
  }
  return !isTiny(shared(area, reachablePage())) && (isScrolledInto || !isCovered(field, area));
}
