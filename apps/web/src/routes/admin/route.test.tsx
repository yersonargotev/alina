/**
 * Tests for admin/route.tsx responsive header classes.
 *
 * Strategy: Assert class string patterns directly on the source file.
 * Full AdminLayout render requires TanStack Router context + auth session;
 * we avoid that by testing the constants and markup patterns that drive
 * the rendered output — a deliberate tradeoff documented in the design.
 */

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const SOURCE_PATH = path.resolve(import.meta.dir, "route.tsx");
const source = readFileSync(SOURCE_PATH, "utf-8");

// Top-level regex constants (required by useTopLevelRegex rule)
const DESKTOP_NAV_GAP1_RE = /hidden items-center[^"]*gap-1/;
const DESKTOP_NAV_LG_GAP2_RE = /hidden items-center[^"]*lg:gap-2/;
const DESKTOP_NAV_CLASS_RE = /hidden items-center[^"'`]*/;
const BARE_GAP2_RE = /(?<!lg:)gap-2/;
const NAV_LINK_CLASS_PX2_RE = /inline-flex items-center[^"'`]*px-2/;
const NAV_LINK_CLASS_LG_PX3_RE = /inline-flex items-center[^"'`]*lg:px-3/;
const NAV_LINK_CLASS_EXTRACT_RE =
  /const navLinkClass\s*=\s*["'`](?<classes>[^"'`]+)["'`]/;
const BARE_PX3_RE = /(?<!lg:)px-3/;
const HIDDEN_LG_INLINE_RE = /hidden md:inline/;
const TITLE_LINK_LABEL_RE = /title=\{link\.label\}/;
const LG_INLINE_RE = /lg:inline/;
const SM_INLINE_RE = /sm:inline/;
const LINK_LABEL_JSX_RE = /\{link\.label\}/;
const ACTIVE_PROPS_RE = /activeProps.*bg-accent text-accent-foreground/;
const DESKTOP_NAV_BLOCK_RE =
  /\{\/\* Desktop nav \*\/\}[\s\S]*?\{\/\* Right side/;
const ACTIVE_CLASS_EXTRACT_RE =
  /activeProps.*className:\s*["'`](?<classes>[^"'`]+)["'`]/;

// ---------------------------------------------------------------------------
// T1.1 — Nav container gap: must have `gap-1 lg:gap-2`, NOT bare `gap-2`
// ---------------------------------------------------------------------------
describe("T1.1 — Desktop nav container gap classes", () => {
  it("contains gap-1 class in desktop nav container", () => {
    expect(source).toMatch(DESKTOP_NAV_GAP1_RE);
  });

  it("contains lg:gap-2 class in desktop nav container", () => {
    expect(source).toMatch(DESKTOP_NAV_LG_GAP2_RE);
  });

  it("does NOT have a bare standalone gap-2 (without lg: prefix) in the desktop nav container", () => {
    const desktopNavClassMatch = source.match(DESKTOP_NAV_CLASS_RE);
    expect(desktopNavClassMatch).not.toBeNull();
    const desktopNavClass = desktopNavClassMatch?.[0] ?? "";
    expect(desktopNavClass).not.toMatch(BARE_GAP2_RE);
  });
});

// ---------------------------------------------------------------------------
// T1.2 — navLinkClass: must have `px-2 lg:px-3`, NOT bare `px-3`
// ---------------------------------------------------------------------------
describe("T1.2 — navLinkClass padding classes", () => {
  it("navLinkClass contains px-2", () => {
    expect(source).toMatch(NAV_LINK_CLASS_PX2_RE);
  });

  it("navLinkClass contains lg:px-3", () => {
    expect(source).toMatch(NAV_LINK_CLASS_LG_PX3_RE);
  });

  it("navLinkClass does NOT contain bare px-3 (without lg: prefix)", () => {
    const navLinkClassMatch = source.match(NAV_LINK_CLASS_EXTRACT_RE);
    expect(navLinkClassMatch).not.toBeNull();
    const classValue = navLinkClassMatch?.[1] ?? "";
    expect(classValue).toContain("lg:px-3");
    expect(classValue).not.toMatch(BARE_PX3_RE);
  });
});

// ---------------------------------------------------------------------------
// T1.3 — Nav link labels wrapped in <span className="hidden md:inline">
// ---------------------------------------------------------------------------
describe("T1.3 — Nav link label wrapped in responsive span", () => {
  it('desktop nav label is wrapped in <span className="hidden md:inline">', () => {
    expect(source).toMatch(HIDDEN_LG_INLINE_RE);
  });

  it("the span wrapper appears inside the desktop nav link render", () => {
    const desktopNavIdx = source.indexOf("hidden items-center");
    const spanIdx = source.indexOf("hidden md:inline");
    expect(desktopNavIdx).toBeGreaterThan(-1);
    expect(spanIdx).toBeGreaterThan(desktopNavIdx);
  });
});

// ---------------------------------------------------------------------------
// T1.4 — Nav links have title attribute equal to link label
// ---------------------------------------------------------------------------
describe("T1.4 — Desktop nav links have title attribute", () => {
  it("Link has title={link.label} in desktop nav render", () => {
    expect(source).toMatch(TITLE_LINK_LABEL_RE);
  });

  it("title prop appears in the desktop nav block (not mobile)", () => {
    const desktopNavIdx = source.indexOf("hidden items-center");
    const titleIdx = source.indexOf("title={link.label}");
    expect(titleIdx).toBeGreaterThan(desktopNavIdx);
  });
});

// ---------------------------------------------------------------------------
// T1.5 — Username span uses lg:inline, NOT sm:inline
// ---------------------------------------------------------------------------
describe("T1.5 — Username span visibility breakpoint", () => {
  it("username span uses lg:inline", () => {
    expect(source).toMatch(LG_INLINE_RE);
  });

  it("username span does NOT use sm:inline", () => {
    expect(source).not.toMatch(SM_INLINE_RE);
  });
});

// ---------------------------------------------------------------------------
// T1.6 — Active state preserved on desktop nav links at all breakpoints
// ---------------------------------------------------------------------------
describe("T1.6 — Active state preserved at medium desktop", () => {
  it("desktop nav links have activeProps with bg-accent", () => {
    const desktopBlock = source.match(DESKTOP_NAV_BLOCK_RE)?.[0] ?? "";
    expect(desktopBlock).toMatch(ACTIVE_PROPS_RE);
  });

  it("active state classes are NOT behind a lg: breakpoint prefix", () => {
    const desktopBlock = source.match(DESKTOP_NAV_BLOCK_RE)?.[0] ?? "";
    const activeMatch = desktopBlock.match(ACTIVE_CLASS_EXTRACT_RE);
    expect(activeMatch).not.toBeNull();
    const activeClasses = activeMatch?.[1] ?? "";
    expect(activeClasses).not.toContain("lg:bg-accent");
    expect(activeClasses).toContain("bg-accent");
  });
});

// ---------------------------------------------------------------------------
// T4 — Mobile nav regression: labels render directly (no hidden lg:inline wrapper)
// ---------------------------------------------------------------------------
describe("T4 — Mobile nav unaffected", () => {
  it("mobile nav links render label directly without hidden lg:inline span", () => {
    const mobileNavStart = source.indexOf("md:hidden");
    const mobileNavEndFallback = source.indexOf("Desktop nav");
    const mobileBlock = source.slice(
      mobileNavStart,
      mobileNavEndFallback > mobileNavStart
        ? mobileNavEndFallback
        : mobileNavStart + 500
    );
    expect(mobileBlock).not.toMatch(HIDDEN_LG_INLINE_RE);
  });

  it("mobile nav renders link.label as direct JSX expression", () => {
    const mobileNavEndFallback = source.indexOf("Desktop nav");
    const mobileSection = source.slice(0, mobileNavEndFallback);
    expect(mobileSection).toMatch(LINK_LABEL_JSX_RE);
  });
});
