import { Button } from "@pan-de-yuca/ui/components/button";
import { ConnectionBanner } from "@pan-de-yuca/ui/components/pos/connection-banner";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { ChefHat, LogOut } from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";

export const Route = createFileRoute("/cocina")({
  beforeLoad: createRoleGuard(["cocina", "admin"]),
  component: CocinaLayout,
});

function CocinaLayout() {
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
    <div className="flex h-full flex-col bg-background">
      <ConnectionBanner />

      <nav className="flex items-center justify-between border-b bg-card px-4 py-3">
        <div className="flex items-center gap-3">
          <Link
            activeProps={{ className: "bg-accent" }}
            className="inline-flex items-center gap-2 rounded-md px-4 py-2 font-bold text-base transition-colors hover:bg-accent"
            to="/cocina"
          >
            <ChefHat aria-hidden="true" className="size-5" />
            Pedidos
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
            <LogOut aria-hidden="true" className="size-5" />
          </Button>
        </div>
      </nav>

      <div className="flex-1 overflow-auto">
        <Outlet />
      </div>
    </div>
  );
}
