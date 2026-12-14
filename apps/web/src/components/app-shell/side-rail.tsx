import { TONE_CLASSES } from "@alina/ui/lib/tone";
import { cn } from "@alina/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import { PanelRightClose, PanelRightOpen, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { filterGroups } from "./nav";
import type { ShellNav } from "./nav";
import { useRailPinned } from "./use-rail-pinned";

const HOVER_INTENT_MS = 120;
const LIFTED = "bg-card ring-border shadow-sm ring-1";
const PRESS =
  "transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100";

/**
 * Desktop navigation, Chrome vertical-tabs style. A 56px icon rail docks
 * right; hovering it (after a short intent delay) or focusing it with the
 * keyboard reveals the full panel over the content with a clip-path wipe, so
 * nothing reflows and the icons never move. Pinning makes the aside take the
 * panel's width and the content makes room.
 */
export function SideRail({ groups, primary }: ShellNav) {
  const [pinned, setPinned] = useRailPinned();
  const [peek, setPeek] = useState(false);
  const [query, setQuery] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const open = pinned || peek;
  const visibleGroups = filterGroups(groups, query);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- hover intent and focus-within for the links and buttons inside; the aside itself takes no action
    <aside
      aria-label="Navegación"
      className={cn(
        "relative z-30 hidden shrink-0 md:block",
        pinned ? "w-66" : "w-14"
      )}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setPeek(false);
        }
      }}
      onFocus={(event) => {
        // Keyboard focus reveals the panel; a tap or click focusing a link
        // must not, or touch tablets would open it on every navigation.
        if (event.target.matches(":focus-visible")) {
          setPeek(true);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setPeek(false);
        }
      }}
      onPointerEnter={(event) => {
        if (pinned || event.pointerType !== "mouse") {
          return;
        }
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setPeek(true), HOVER_INTENT_MS);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") {
          return;
        }
        window.clearTimeout(timer.current);
        setPeek(false);
      }}
    >
      <div
        className={cn(
          "bg-muted absolute inset-y-0 right-0 flex w-66 flex-col px-2.5 pb-3 transition-[clip-path] ease-out motion-reduce:transition-none",
          open ? "duration-200" : "duration-150",
          peek && !pinned && "rounded-l-surface shadow-xl"
        )}
        data-open={open}
        data-testid="side-rail"
        style={{
          clipPath: open
            ? "inset(0 0 0 -48px)"
            : "inset(0 0 0 calc(100% - 3.5rem))",
        }}
      >
        <button
          aria-pressed={pinned}
          className={cn("group/row mt-1 w-full rounded-xl text-left", PRESS)}
          onClick={() => {
            setPinned(!pinned);
            setPeek(false);
          }}
          title={open ? undefined : "Fijar barra abierta"}
          type="button"
        >
          <RowBody
            icon={pinned ? PanelRightClose : PanelRightOpen}
            label={pinned ? "Contraer barra" : "Fijar barra abierta"}
            open={open}
          />
        </button>

        <label
          className={cn(
            "mb-2 flex h-11 shrink-0 items-center gap-2 rounded-xl pl-3",
            open && "bg-card ring-border ring-1"
          )}
        >
          <span className="sr-only">Buscar sección</span>
          <input
            className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-sm outline-none"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar sección"
            type="search"
            value={query}
          />
          <span className="grid size-9 shrink-0 place-items-center">
            <Search aria-hidden="true" className="size-[18px]" />
          </span>
        </label>

        <div className="border-border -mx-2.5 mb-2 border-t" />

        <nav className="-mx-2.5 flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-2.5">
          {visibleGroups.map((group) => (
            <div className="relative flex flex-col gap-0.5" key={group.label}>
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-9 -right-1.5 bottom-1 w-0.5 rounded-full opacity-50",
                  TONE_CLASSES[group.tone].dot
                )}
              />
              <div className="flex h-8 items-center gap-2 pl-3">
                <span
                  className={cn(
                    "flex-1 truncate text-xs font-semibold tracking-wide uppercase",
                    TONE_CLASSES[group.tone].text
                  )}
                >
                  {group.label}
                </span>
                <span
                  aria-hidden="true"
                  className="grid w-9 shrink-0 place-items-center"
                >
                  <span
                    className={cn(
                      "h-1.5 w-5 rounded-full",
                      TONE_CLASSES[group.tone].dot
                    )}
                  />
                </span>
              </div>
              {group.items.map((item) => (
                <Link
                  activeOptions={{ exact: item.exact ?? false }}
                  className={cn(
                    "group/row focus-visible:ring-ring block rounded-xl outline-none focus-visible:ring-2",
                    PRESS
                  )}
                  key={item.to}
                  title={open ? undefined : item.label}
                  to={item.to}
                >
                  {({ isActive }) => (
                    <RowBody
                      active={isActive}
                      count={item.count}
                      icon={item.icon}
                      label={item.label}
                      open={open}
                    />
                  )}
                </Link>
              ))}
            </div>
          ))}
          {visibleGroups.length === 0 ? (
            <p className="text-muted-foreground px-3 py-2 text-sm">
              Ninguna sección coincide.
            </p>
          ) : null}
        </nav>

        <Link
          className={cn(
            "focus-visible:ring-ring mt-2 flex h-11 w-full shrink-0 items-center gap-2 rounded-xl pl-3 text-sm font-semibold outline-none focus-visible:ring-2",
            open && "bg-primary text-primary-foreground",
            PRESS
          )}
          title={open ? undefined : primary.label}
          to={primary.to}
        >
          <span className="min-w-0 flex-1 truncate">{primary.label}</span>
          <span
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-xl",
              !open && "bg-primary text-primary-foreground"
            )}
          >
            <primary.icon aria-hidden="true" className="size-[18px]" />
          </span>
        </Link>
      </div>
    </aside>
  );
}

/**
 * A row is [label … count][icon]: the icon sits in the last 36px so it lines
 * up with the collapsed rail and never moves when the panel opens.
 */
function RowBody({
  icon: Icon,
  label,
  open,
  active = false,
  count,
}: {
  active?: boolean;
  count?: number;
  icon: LucideIcon;
  label: string;
  open: boolean;
}) {
  return (
    <span
      className={cn(
        "flex h-11 items-center gap-2 rounded-xl pl-3 text-sm font-medium",
        open && active && LIFTED,
        open && !active && "group-hover/row:bg-accent"
      )}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {open ? <CountBadge count={count} /> : null}
      <span
        className={cn(
          "relative grid size-9 shrink-0 place-items-center rounded-xl",
          !open && active && LIFTED,
          !open && !active && "group-hover/row:bg-accent"
        )}
      >
        <Icon aria-hidden="true" className="size-[18px]" />
        {!open && count ? (
          <span className="bg-brand ring-muted absolute top-1 right-1 size-2 rounded-full ring-2" />
        ) : null}
      </span>
    </span>
  );
}

export function CountBadge({
  count,
  className,
}: {
  className?: string;
  count?: number;
}): ReactNode {
  if (!count) {
    return null;
  }
  return (
    <span
      className={cn(
        "bg-brand-soft text-brand grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
        className
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
