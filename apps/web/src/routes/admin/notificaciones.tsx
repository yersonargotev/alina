import { Button } from "@alina/ui/components/button";
import { Checkbox } from "@alina/ui/components/checkbox";
import { ToneBadge } from "@alina/ui/components/data-list";
import { Label } from "@alina/ui/components/label";
import { Page, PageHeader } from "@alina/ui/components/page";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/notificaciones")({
  component: AdminNotificaciones,
});

type Role = "admin" | "mesera" | "cocina" | "caja";
type NotificationEvent =
  | "order_created"
  | "items_added"
  | "order_cancelled"
  | "order_in_progress"
  | "order_ready"
  | "order_delivered"
  | "order_paid";
type FlagKey = "ephemeral" | "persisted" | "sound";

interface NotificationConfigRow {
  ephemeral: boolean;
  event: NotificationEvent;
  id: string;
  persisted: boolean;
  role: Role;
  sound: boolean;
}

const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  mesera: "Mesera",
  cocina: "Cocina",
  caja: "Caja",
};

const EVENT_LABELS: Record<NotificationEvent, string> = {
  order_created: "Pedido creado",
  items_added: "Ítems agregados",
  order_cancelled: "Pedido cancelado",
  order_in_progress: "Pedido en preparación",
  order_ready: "Pedido listo",
  order_delivered: "Pedido entregado",
  order_paid: "Pedido pagado",
};

const FLAG_LABELS: Record<FlagKey, string> = {
  ephemeral: "Toast",
  persisted: "Persistida",
  sound: "Sonido",
};

const ROLES: Role[] = ["admin", "mesera", "cocina", "caja"];
const EVENTS: NotificationEvent[] = [
  "order_created",
  "items_added",
  "order_cancelled",
  "order_in_progress",
  "order_ready",
  "order_delivered",
  "order_paid",
];

function AdminNotificaciones() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const configQuery = useQuery(trpc.notificationConfig.listAll.queryOptions());

  const invalidateConfig = () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.notificationConfig.listAll.queryKey(),
    });

    for (const role of ROLES) {
      void queryClient.invalidateQueries({
        queryKey: trpc.notificationConfig.listByRole.queryKey({ role }),
      });
    }
  };

  const upsertManyMutation = useMutation(
    trpc.notificationConfig.upsertMany.mutationOptions({
      onSuccess: () => {
        invalidateConfig();
        toast.success("Configuración actualizada");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const resetDefaultsMutation = useMutation(
    trpc.notificationConfig.resetDefaults.mutationOptions({
      onSuccess: () => {
        invalidateConfig();
        toast.success("Configuración restablecida");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const header = (
    <PageHeader
      actions={
        <Button
          disabled={resetDefaultsMutation.isPending}
          onClick={() => resetDefaultsMutation.mutate()}
          variant="outline"
        >
          <RotateCcw aria-hidden="true" className="mr-1 size-4" />
          Restablecer valores
        </Button>
      }
      description="Configura por rol y evento si la notificación muestra toast, se persiste o reproduce sonido."
      title="Notificaciones"
    />
  );

  if (configQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={4} />
      </Page>
    );
  }

  if (configQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar la configuración de notificaciones.
        </p>
      </Page>
    );
  }

  const configs = (configQuery.data ?? []) as NotificationConfigRow[];
  const configMap = new Map(
    configs.map((config) => [`${config.role}:${config.event}`, config] as const)
  );

  const getConfig = (
    role: Role,
    event: NotificationEvent
  ): NotificationConfigRow | undefined => configMap.get(`${role}:${event}`);

  const handleToggle = (
    role: Role,
    event: NotificationEvent,
    flag: FlagKey
  ) => {
    const config = getConfig(role, event);

    if (!config) {
      toast.error("Configuración no encontrada");
      return;
    }

    upsertManyMutation.mutate({
      configs: [
        {
          role,
          event,
          ephemeral:
            flag === "ephemeral" ? !config.ephemeral : config.ephemeral,
          persisted:
            flag === "persisted" ? !config.persisted : config.persisted,
          sound: flag === "sound" ? !config.sound : config.sound,
        },
      ],
    });
  };

  return (
    <Page>
      {header}

      <div className="bg-card ring-border rounded-surface hidden overflow-x-auto shadow-sm ring-1 md:block">
        <table
          aria-label="Matriz de configuración"
          className="w-full min-w-3xl text-sm"
        >
          <thead className="text-muted-foreground text-xs">
            <tr>
              <th
                className="bg-muted border-border h-11 border-b px-4 text-left font-medium whitespace-nowrap"
                scope="col"
              >
                Evento
              </th>
              {ROLES.map((role) => (
                <th
                  className="bg-muted border-border h-11 border-b px-4 text-left font-medium whitespace-nowrap"
                  key={role}
                  scope="col"
                >
                  {ROLE_LABELS[role]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {EVENTS.map((event) => (
              <tr className="align-top" key={event}>
                <th className="px-4 py-3 text-left font-normal" scope="row">
                  <p className="font-medium">{EVENT_LABELS[event]}</p>
                  <p className="text-muted-foreground text-xs">{event}</p>
                </th>
                {ROLES.map((role) => {
                  const config = getConfig(role, event);

                  return (
                    <td className="px-4 py-3" key={`${role}:${event}`}>
                      {config ? (
                        <div className="space-y-2">
                          {(Object.keys(FLAG_LABELS) as FlagKey[]).map(
                            (flag) => {
                              const inputId = `${role}-${event}-${flag}-desktop`;

                              return (
                                <label
                                  className="flex cursor-pointer items-center gap-2"
                                  htmlFor={inputId}
                                  key={flag}
                                >
                                  <Checkbox
                                    checked={config[flag]}
                                    disabled={upsertManyMutation.isPending}
                                    id={inputId}
                                    onCheckedChange={() =>
                                      handleToggle(role, event, flag)
                                    }
                                  />
                                  <span>{FLAG_LABELS[flag]}</span>
                                </label>
                              );
                            }
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Sin datos</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-3 md:hidden">
        {ROLES.map((role) => (
          <section
            aria-labelledby={`notifications-role-${role}`}
            className="bg-card ring-border rounded-surface flex flex-col gap-4 p-4 shadow-sm ring-1"
            key={role}
          >
            <div className="flex items-center justify-between gap-3">
              <h2
                className="text-base font-semibold"
                id={`notifications-role-${role}`}
              >
                {ROLE_LABELS[role]}
              </h2>
              <ToneBadge tone="muted">
                {configs.filter((c) => c.role === role).length} eventos
              </ToneBadge>
            </div>
            <div className="divide-border flex flex-col divide-y">
              {EVENTS.map((event) => {
                const config = getConfig(role, event);

                if (!config) {
                  return null;
                }

                return (
                  <div
                    className="space-y-1 py-3 first:pt-0 last:pb-0"
                    key={`${role}:${event}`}
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {EVENT_LABELS[event]}
                      </p>
                      <p className="text-muted-foreground text-xs">{event}</p>
                    </div>

                    <div className="grid">
                      {(Object.keys(FLAG_LABELS) as FlagKey[]).map((flag) => {
                        const inputId = `${role}-${event}-${flag}`;

                        return (
                          <div
                            className="flex min-h-11 items-center justify-between gap-3"
                            key={flag}
                          >
                            <Label className="text-sm" htmlFor={inputId}>
                              {FLAG_LABELS[flag]}
                            </Label>
                            <Checkbox
                              checked={config[flag]}
                              disabled={upsertManyMutation.isPending}
                              id={inputId}
                              onCheckedChange={() =>
                                handleToggle(role, event, flag)
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Page>
  );
}
