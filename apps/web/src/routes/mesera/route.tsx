import { Button } from "@pan-de-yuca/ui/components/button";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { ClipboardList, Grid3X3, LogOut } from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";

export const Route = createFileRoute("/mesera")({
  beforeLoad: createRoleGuard(["mesera", "admin"]),
  component: MeseraLayout,
});

function MeseraLayout() {
  const { session } = Route.useRouteContext();

  const handleLogout = () => {
    authClient.signOut({
      fetchOptions: {
        onSuccess: () => {
          window.location.href = "/login";
        },
      },
    });
  };

  return (
    <div className="flex h-full flex-col">
      <nav className="flex items-center justify-between border-b px-4 py-2">
        <div className="flex items-center gap-2">
          <Link
            activeProps={{ className: "bg-accent" }}
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent"
            to="/mesera"
          >
            <Grid3X3 aria-hidden="true" className="size-4" />
            Mesas
          </Link>
          <Link
            activeProps={{ className: "bg-accent" }}
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent"
            to="/mesera/nuevo-pedido"
          >
            <ClipboardList aria-hidden="true" className="size-4" />
            Nuevo Pedido
          </Link>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-muted-foreground text-sm">
            {session?.user.name}
          </span>
          <Button
            aria-label="Cerrar sesión"
            onClick={handleLogout}
            size="sm"
            variant="ghost"
          >
            <LogOut aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </nav>

      <div className="flex-1 overflow-auto">
        <Outlet />
      </div>
    </div>
  );
}
