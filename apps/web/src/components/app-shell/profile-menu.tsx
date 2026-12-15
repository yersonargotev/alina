import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@alina/ui/components/dropdown-menu";
import { LogOut, Plug } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { authClient } from "@/lib/auth-client";

import { ConnectedAppsDialog } from "./connected-apps-dialog";

const initialsOf = (name: string) =>
  name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase("es"))
    .join("");

const signOut = () => {
  void authClient.signOut({
    fetchOptions: {
      onSuccess: () => {
        window.location.href = "/login";
      },
    },
  });
};

export function ProfileMenu({
  name,
  email,
  children,
}: {
  /** Role-specific menu items, shown between the identity and sign-out */
  children?: ReactNode;
  email: string;
  name: string;
}) {
  // Mounted on first open, so the shell asks for nothing until it is needed.
  const [connectedApps, setConnectedApps] = useState<"open" | "closed">();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              aria-label={`Perfil de ${name}`}
              className="hover:bg-accent aria-expanded:bg-accent focus-visible:ring-ring rounded-control flex h-11 items-center gap-2 pr-1 pl-1 transition-transform duration-150 ease-out outline-none focus-visible:ring-2 active:scale-[0.97] motion-reduce:active:scale-100 lg:pr-3"
              type="button"
            />
          }
        >
          <span className="bg-primary text-primary-foreground grid size-9 place-items-center rounded-full text-xs font-semibold">
            {initialsOf(name)}
          </span>
          <span className="hidden max-w-40 truncate text-sm font-medium lg:block">
            {name}
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="text-muted-foreground truncate text-xs">{email}</p>
          </div>
          {children ? (
            <>
              <DropdownMenuSeparator />
              {children}
            </>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setConnectedApps("open")}>
            <Plug aria-hidden="true" />
            Aplicaciones conectadas
          </DropdownMenuItem>
          <DropdownMenuItem onClick={signOut} variant="destructive">
            <LogOut aria-hidden="true" />
            Cerrar sesión
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {connectedApps ? (
        <ConnectedAppsDialog
          onOpenChange={(open) => setConnectedApps(open ? "open" : "closed")}
          open={connectedApps === "open"}
        />
      ) : null}
    </>
  );
}
