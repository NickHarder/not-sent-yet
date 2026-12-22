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
            !over.contains(field) &&
            isSolid(over) &&
            !isPinned(over),
        );
    }),
  );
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
    opacity *= Number(style.opacity);
    const holdsPlaced = style.transform !== "none" || style.filter !== "none";
    const isPlacedElsewhere =
      element !== field &&
      ((placedAs === "absolute" && style.position === "static" && !holdsPlaced) ||
        (placedAs === "fixed" && !holdsPlaced));
    if (!isPlacedElsewhere) {
      const isPage = element === document.body || element === document.documentElement;
      if (element !== field && !isPage && style.display !== "inline") {
        const box = element.getBoundingClientRect();
        const scrolls = /auto|scroll/.test(`${style.overflowX} ${style.overflowY}`);
        if (scrolls) {
          // It can be scrolled into view, unless it lies before the start.
          const isBeforeStart =
            area.right - box.left + element.scrollLeft < FEWEST_PIXELS ||
            area.bottom - box.top + element.scrollTop < FEWEST_PIXELS;
          if (isBeforeStart) {
            return false;
          }
          area = box;
          isScrolledInto = true;
        } else {
          const cutsAcross = /hidden|clip/.test(style.overflowX);
          const cutsDown = /hidden|clip/.test(style.overflowY);
          area = shared(area, {
            left: cutsAcross ? box.left : Number.NEGATIVE_INFINITY,
            right: cutsAcross ? box.right : Number.POSITIVE_INFINITY,
            top: cutsDown ? box.top : Number.NEGATIVE_INFINITY,
            bottom: cutsDown ? box.bottom : Number.POSITIVE_INFINITY,
          });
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
  const page = document.scrollingElement ?? document.documentElement;
  const onPage = shared(area, {
    left: -page.scrollLeft,
    top: -page.scrollTop,
    right: Math.max(page.scrollWidth, innerWidth) - page.scrollLeft,
    bottom: Math.max(page.scrollHeight, innerHeight) - page.scrollTop,
  });
  return !isTiny(onPage) && (isScrolledInto || !isCovered(field, area));
}
