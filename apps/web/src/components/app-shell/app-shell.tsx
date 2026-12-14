import type { ReactNode } from "react";

import { NotificationBell } from "@/components/notification-bell";
import { ThemeToggle } from "@/components/theme-toggle";

import { MobileNav } from "./mobile-nav";
import type { ShellNav } from "./nav";
import { ProfileMenu } from "./profile-menu";
import { SideRail } from "./side-rail";

/**
 * The frame every role shares. The header holds only notifications, the theme
 * toggle and the profile menu; navigation lives in the right rail (desktop) or
 * the bottom-right pill (mobile). Header and rail sit on `bg-muted`; the
 * content area is a `bg-background` sheet, like Chrome's content area.
 */
export function AppShell({
  areaLabel,
  children,
  nav,
  profileItems,
  user,
}: {
  /** The area's name next to the wordmark, e.g. "Caja" */
  areaLabel: string;
  children: ReactNode;
  nav: ShellNav;
  profileItems?: ReactNode;
  user: { email: string; name: string };
}) {
  return (
    <div className="bg-muted flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 pr-2 pl-4 md:pr-4 md:pl-6">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="font-display text-2xl leading-none font-semibold italic">
            Alina
          </span>
          <span className="text-muted-foreground truncate text-xs font-medium tracking-wide uppercase">
            {areaLabel}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <NotificationBell />
          <ThemeToggle />
          <ProfileMenu email={user.email} name={user.name}>
            {profileItems}
          </ProfileMenu>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="bg-background md:ring-border md:rounded-tr-surface min-w-0 flex-1 overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0 md:ring-1">
          {children}
        </main>
        <SideRail {...nav} />
      </div>

      <MobileNav {...nav} />
    </div>
  );
}
