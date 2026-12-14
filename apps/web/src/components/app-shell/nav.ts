import type { Tone } from "@alina/ui/lib/tone";
import type { LinkProps } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";

export interface NavItem {
  /** Live count shown as a dot on the rail and a badge when expanded */
  count?: number;
  /** Match the path exactly (section index routes) */
  exact?: boolean;
  icon: LucideIcon;
  label: string;
  to: NonNullable<LinkProps["to"]>;
}

export interface NavGroup {
  items: NavItem[];
  label: string;
  tone: Tone;
}

export interface PrimaryAction {
  icon: LucideIcon;
  label: string;
  to: NonNullable<LinkProps["to"]>;
}

export interface ShellNav {
  groups: NavGroup[];
  primary: PrimaryAction;
}

export const filterGroups = (groups: NavGroup[], query: string): NavGroup[] => {
  const q = query.trim().toLocaleLowerCase("es");
  if (!q) {
    return groups;
  }
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        item.label.toLocaleLowerCase("es").includes(q)
      ),
    }))
    .filter((group) => group.items.length > 0);
};

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /** The page pins its own bar to the bottom on mobile; lift the nav pill above it */
    mobileBottomBar?: boolean;
  }
}

/** Pinned rail state, remembered per device */
export const RAIL_PINNED_KEY = "alina.rail.pinned";
