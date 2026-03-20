import { Button } from "@pan-de-yuca/ui/components/button";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import {
  Grid3X3,
  LayoutDashboard,
  LogOut,
  Package,
  Tags,
  Users,
} from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";

export const Route = createFileRoute("/admin")({
  beforeLoad: createRoleGuard(["admin"]),
  component: AdminLayout,
});

const NAV_LINKS = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/admin/productos", label: "Productos", icon: Package, exact: false },
  { to: "/admin/categorias", label: "Categorias", icon: Tags, exact: false },
  { to: "/admin/mesas", label: "Mesas", icon: Grid3X3, exact: false },
  { to: "/admin/usuarios", label: "Usuarios", icon: Users, exact: false },
] as const;

function AdminLayout() {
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
          {NAV_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                activeOptions={link.exact ? { exact: true } : undefined}
                activeProps={{ className: "bg-accent text-accent-foreground" }}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent hover:text-accent-foreground"
                key={link.to}
                to={link.to}
              >
                <Icon aria-hidden="true" className="size-4" />
                {link.label}
              </Link>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <span className="text-muted-foreground text-sm">
            {session?.user.name}
          </span>
          <Button
            aria-label="Cerrar sesion"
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
