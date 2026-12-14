import { buttonVariants } from "@alina/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@alina/ui/components/sheet";
import { TONE_CLASSES } from "@alina/ui/lib/tone";
import { cn } from "@alina/ui/lib/utils";
import { Link, useMatches, useMatchRoute } from "@tanstack/react-router";
import { useState } from "react";

import type { NavItem, ShellNav } from "./nav";
import { CountBadge } from "./side-rail";

/** The nav item (or primary action) that owns the current URL */
const useCurrentItem = ({ groups, primary }: ShellNav) => {
  const matchRoute = useMatchRoute();
  const candidates: Pick<NavItem, "exact" | "icon" | "label" | "to">[] = [
    ...groups.flatMap((group) => group.items),
    primary,
  ];
  return candidates
    .filter((item) => matchRoute({ fuzzy: !item.exact, to: item.to }))
    .toSorted((a, b) => b.to.length - a.to.length)[0];
};

/**
 * Mobile navigation: a thumb-reach pill bottom-right (current section and the
 * number of sections, like Chrome's tab counter) opens the grouped list.
 */
export function MobileNav(nav: ShellNav) {
  const { groups, primary } = nav;
  const [open, setOpen] = useState(false);
  const current = useCurrentItem(nav);
  const sectionCount = groups.reduce(
    (total, group) => total + group.items.length,
    0
  );
  const liftForBottomBar = useMatches({
    select: (matches) =>
      matches.some((match) => match.staticData.mobileBottomBar),
  });
  const close = () => setOpen(false);
  const CurrentIcon = current?.icon;

  return (
    <Sheet onOpenChange={setOpen} open={open} side="right">
      <SheetTrigger
        render={
          <button
            aria-label={`Secciones${current ? `: ${current.label}` : ""}`}
            className={cn(
              "bg-primary text-primary-foreground rounded-control fixed right-4 z-40 flex h-14 max-w-[calc(100vw-2rem)] items-center gap-3 pr-4 pl-5 text-sm font-semibold shadow-xl transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100 md:hidden",
              liftForBottomBar
                ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]"
                : "bottom-[calc(1rem+env(safe-area-inset-bottom))]"
            )}
            type="button"
          />
        }
      >
        {CurrentIcon ? (
          <CurrentIcon aria-hidden="true" className="size-5 shrink-0" />
        ) : null}
        <span className="truncate">{current?.label ?? "Secciones"}</span>
        <span
          aria-hidden="true"
          className="grid size-6 shrink-0 place-items-center rounded-md border-2 border-current text-[11px] tabular-nums"
        >
          {sectionCount}
        </span>
      </SheetTrigger>
      <SheetContent className="w-[86%] gap-0 overflow-y-auto p-0" side="right">
        <div className="p-4 pr-12">
          <SheetTitle className="font-display text-xl font-semibold">
            Secciones
          </SheetTitle>
        </div>
        <nav aria-label="Secciones" className="flex flex-1 flex-col gap-4 px-2">
          {groups.map((group) => (
            <div className="flex flex-col gap-0.5" key={group.label}>
              <p
                className={cn(
                  "flex items-center gap-2 px-3 pb-1 text-xs font-semibold tracking-wide uppercase",
                  TONE_CLASSES[group.tone].text
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-4 rounded-full",
                    TONE_CLASSES[group.tone].dot
                  )}
                />
                {group.label}
              </p>
              {group.items.map((item) => (
                <Link
                  activeOptions={{ exact: item.exact ?? false }}
                  activeProps={{
                    className: "bg-card ring-border shadow-sm ring-1",
                  }}
                  className="hover:bg-accent focus-visible:ring-ring flex h-12 items-center gap-3 rounded-xl px-3 text-base font-medium outline-none focus-visible:ring-2"
                  key={item.to}
                  onClick={close}
                  to={item.to}
                >
                  <item.icon aria-hidden="true" className="size-5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <CountBadge count={item.count} />
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-border bg-background sticky bottom-0 mt-4 border-t p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Link
            className={buttonVariants({ className: "w-full", size: "lg" })}
            onClick={close}
            to={primary.to}
          >
            <primary.icon aria-hidden="true" />
            {primary.label}
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}
