import { useRealtimeConnection, useRealtimeTopic } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import { Label } from "@alina/ui/components/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@alina/ui/components/sheet";
import { Switch } from "@alina/ui/components/switch";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createFileRoute,
  Link,
  Outlet,
  useMatches,
} from "@tanstack/react-router";
import {
  CalendarClock,
  History,
  LogOut,
  Menu,
  Package,
  Receipt,
  Scissors,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { NotificationBell } from "@/components/notification-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";
import { useTRPC } from "@/utils/trpc";
import { useOrderNotifications } from "@/utils/use-order-notifications";

export const Route = createFileRoute("/caja")({
  head: () => getPrivatePageHead("Caja", "/caja"),
  beforeLoad: createRoleGuard(["caja", "admin"]),
  component: CajaLayout,
});

const NAV_LINKS = [
  { to: "/caja", label: "Cobrar", icon: Receipt, exact: true },
  {
    to: "/caja/encargos",
    label: "Encargos",
    icon: CalendarClock,
    exact: false,
  },
  { to: "/caja/inventario", label: "Inventario", icon: Package, exact: false },
  { to: "/caja/porciones", label: "Porciones", icon: Scissors, exact: false },
  { to: "/caja/historial", label: "Historial", icon: History, exact: false },
  { to: "/caja/cierre", label: "Cierre", icon: Wallet, exact: false },
] as const;

function handleLogout() {
  authClient.signOut({
    fetchOptions: {
      onSuccess: () => {
        window.location.href = "/login";
      },
    },
  });
}

function CajaLayout() {
  const { session } = Route.useRouteContext();
  useRealtimeConnection();
  useOrderNotifications({ role: "caja", userId: session.user.id });
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [sheetOpen, setSheetOpen] = useState(false);
  const matches = useMatches();

  const summaryQuery = useQuery(trpc.orders.getDailySummary.queryOptions({}));
  const dailyTotal = summaryQuery.data?.totalSales ?? 0;

  const settingQuery = useQuery(
    trpc.settings.get.queryOptions({ key: "caja_can_manage_orders" })
  );
  const cajaCanManageOrders = settingQuery.data?.value === true;
  const settingsQueryKey = trpc.settings.get.queryKey({
    key: "caja_can_manage_orders",
  });

  useRealtimeTopic("store_settings", () => {
    queryClient.invalidateQueries({
      queryKey: settingsQueryKey,
    });
  });

  const updateSetting = useMutation(
    trpc.settings.update.mutationOptions({
      onMutate: async ({ value }) => {
        await queryClient.cancelQueries({
          queryKey: settingsQueryKey,
        });
        const previousSetting = queryClient.getQueryData(settingsQueryKey);
        queryClient.setQueryData(settingsQueryKey, {
          key: "caja_can_manage_orders",
          value,
        });
        return { previousSetting };
      },
      onError: (error, _variables, context) => {
        if (context?.previousSetting !== undefined) {
          queryClient.setQueryData(settingsQueryKey, context.previousSetting);
        }
        toast.error(`Error al actualizar la configuración: ${error.message}`);
      },
      onSuccess: (data) => {
        queryClient.invalidateQueries({
          queryKey: settingsQueryKey,
        });
        toast.success(
          data.value === true
            ? "Gestión de entregas activada"
            : "Gestión de entregas desactivada"
        );
      },
    })
  );

  const currentPageTitle =
    matches.length > 1
      ? (NAV_LINKS.find((link) => matches.some((m) => m.fullPath === link.to))
          ?.label ?? "Caja")
      : "Caja";

  const navLinkClass =
    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent";

  const handleToggleManageOrders = (checked: boolean) => {
    updateSetting.mutate({
      key: "caja_can_manage_orders",
      value: checked,
    });
  };

  return (
    <div className="flex h-full flex-col">
      <nav className="flex items-center justify-between border-b px-3 py-2 md:px-4">
        {/* Mobile nav */}
        <div className="flex items-center gap-2 md:hidden">
          <Sheet onOpenChange={setSheetOpen} open={sheetOpen}>
            <SheetTrigger
              render={<Button aria-label="Menú" size="icon" variant="ghost" />}
            >
              <Menu className="size-5" />
            </SheetTrigger>
            <SheetContent className="w-64" side="left">
              <SheetHeader>
                <SheetTitle>Caja</SheetTitle>
              </SheetHeader>
              <nav className="mt-4 flex flex-col gap-1">
                {NAV_LINKS.map((link) => {
                  const Icon = link.icon;
                  return (
                    <Link
                      activeOptions={link.exact ? { exact: true } : undefined}
                      activeProps={{ className: "bg-accent" }}
                      className="hover:bg-accent inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors"
                      key={link.to}
                      onClick={() => setSheetOpen(false)}
                      to={link.to}
                    >
                      <Icon aria-hidden="true" className="size-4" />
                      {link.label}
                    </Link>
                  );
                })}
                <div className="mt-4 flex items-center justify-between rounded-md border px-3 py-2">
                  <Label
                    className="text-sm"
                    htmlFor="caja-manage-toggle-mobile"
                  >
                    Gestionar entregas
                  </Label>
                  <Switch
                    checked={cajaCanManageOrders}
                    disabled={settingQuery.isLoading || updateSetting.isPending}
                    id="caja-manage-toggle-mobile"
                    onCheckedChange={handleToggleManageOrders}
                  />
                </div>
              </nav>
            </SheetContent>
          </Sheet>
          <span className="text-sm font-semibold">{currentPageTitle}</span>
        </div>

        {/* Desktop nav */}
        <div className="hidden items-center gap-2 md:flex">
          {NAV_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                activeOptions={link.exact ? { exact: true } : undefined}
                activeProps={{ className: "bg-accent" }}
                className={navLinkClass}
                key={link.to}
                to={link.to}
              >
                <Icon aria-hidden="true" className="size-4" />
                {link.label}
              </Link>
            );
          })}
        </div>

        {/* Right side — always visible, responsive */}
        <div className="flex items-center gap-2 md:gap-4">
          <div className="flex items-center gap-2">
            <Label
              className="hidden text-xs sm:inline"
              htmlFor="caja-manage-toggle"
            >
              Gestionar entregas
            </Label>
            <Switch
              checked={cajaCanManageOrders}
              disabled={settingQuery.isLoading || updateSetting.isPending}
              id="caja-manage-toggle"
              onCheckedChange={handleToggleManageOrders}
            />
          </div>

          <NotificationBell />
          <div className="rounded-md bg-emerald-500/10 px-2 py-1 text-emerald-700 md:px-3 dark:text-emerald-400">
            <span className="text-xs font-medium md:text-sm">
              Hoy: ${formatPrice(dailyTotal)}
            </span>
          </div>

          <span className="text-muted-foreground hidden text-sm sm:inline">
            {session?.user.name}
          </span>

          <ThemeToggle />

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
