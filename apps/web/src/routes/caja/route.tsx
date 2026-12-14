import { useRealtimeTopic } from "@alina/realtime";
import { DropdownMenuCheckboxItem } from "@alina/ui/components/dropdown-menu";
import { cn } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import {
  CalendarClock,
  History,
  Package,
  Plus,
  Receipt,
  Scissors,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell/app-shell";
import {
  useActiveOrders,
  useLowStockCount,
} from "@/components/app-shell/live-counts";
import type { ShellNav } from "@/components/app-shell/nav";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";
import { useTRPC } from "@/utils/trpc";
import { useLiveSession } from "@/utils/use-live-session";

export const Route = createFileRoute("/caja")({
  head: () => getPrivatePageHead("Caja", "/caja"),
  beforeLoad: createRoleGuard(["caja", "admin"]),
  component: CajaLayout,
});

function CajaLayout() {
  const { session } = Route.useRouteContext();
  useLiveSession({ role: "caja", userId: session.user.id });
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const activeOrders = useActiveOrders()?.length;
  const lowStock = useLowStockCount();

  const settingQuery = useQuery(
    trpc.settings.get.queryOptions({ key: "caja_can_manage_orders" })
  );
  const cajaCanManageOrders = settingQuery.data?.value === true;
  const settingsQueryKey = trpc.settings.get.queryKey({
    key: "caja_can_manage_orders",
  });

  useRealtimeTopic("store_settings", () => {
    void queryClient.invalidateQueries({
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
        void queryClient.invalidateQueries({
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

  const nav: ShellNav = {
    primary: {
      icon: Plus,
      label: "Nuevo encargo",
      to: "/caja/nuevo-encargo",
    },
    groups: [
      {
        label: "Turno",
        tone: "brand",
        items: [
          {
            count: activeOrders,
            exact: true,
            icon: Receipt,
            label: "Cobrar",
            to: "/caja",
          },
          { icon: CalendarClock, label: "Encargos", to: "/caja/encargos" },
          { icon: History, label: "Historial", to: "/caja/historial" },
          { icon: Wallet, label: "Cierre", to: "/caja/cierre" },
        ],
      },
      {
        label: "Inventario",
        tone: "success",
        items: [
          {
            count: lowStock,
            icon: Package,
            label: "Inventario",
            to: "/caja/inventario",
          },
          { icon: Scissors, label: "Porciones", to: "/caja/porciones" },
        ],
      },
    ],
  };

  return (
    <AppShell
      areaLabel="Caja"
      nav={nav}
      profileItems={
        <DropdownMenuCheckboxItem
          checked={cajaCanManageOrders}
          className="pr-3 [&>[data-slot=dropdown-menu-checkbox-item-indicator]]:hidden"
          disabled={settingQuery.isLoading || updateSetting.isPending}
          onCheckedChange={(checked) =>
            updateSetting.mutate({
              key: "caja_can_manage_orders",
              value: checked,
            })
          }
        >
          <span className="flex-1">Gestionar entregas</span>
          <span
            aria-hidden="true"
            className={cn(
              "flex h-5 w-9 shrink-0 items-center rounded-full p-0.5",
              cajaCanManageOrders ? "bg-primary" : "bg-input"
            )}
          >
            <span
              className={cn(
                "bg-background size-4 rounded-full shadow-sm transition-transform duration-150 ease-out motion-reduce:transition-none",
                cajaCanManageOrders && "translate-x-4"
              )}
            />
          </span>
        </DropdownMenuCheckboxItem>
      }
      user={session.user}
    >
      <Outlet />
    </AppShell>
  );
}
