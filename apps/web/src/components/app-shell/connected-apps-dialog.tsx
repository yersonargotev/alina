import { Button } from "@alina/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@alina/ui/components/empty";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { Skeleton } from "@alina/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

const dateFormatter = new Intl.DateTimeFormat("es", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const dateTimeFormatter = new Intl.DateTimeFormat("es", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * The apps (Claude, Cursor, the CLI...) acting on the person's behalf, each
 * with a revoke action. A revoked app's next call fails and it must ask for
 * consent again.
 */
export function ConnectedAppsDialog({
  onOpenChange,
  open,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const apps = useQuery({
    ...trpc.connectedApps.list.queryOptions(),
    enabled: open,
  });
  const revoke = useMutation(
    trpc.connectedApps.revoke.mutationOptions({
      onSuccess: () => {
        toast.success("Acceso revocado");
        void queryClient.invalidateQueries({
          queryKey: trpc.connectedApps.list.queryKey(),
        });
      },
      onError: (error) => toast.error(error.message),
    })
  );

  return (
    <ResponsiveDialog
      description="Aplicaciones que pueden actuar en tu nombre, con tu rol."
      onOpenChange={onOpenChange}
      open={open}
      title="Aplicaciones conectadas"
    >
      {apps.isPending ? (
        <div className="space-y-2">
          <Skeleton className="rounded-surface h-16" />
          <Skeleton className="rounded-surface h-16" />
        </div>
      ) : null}
      {apps.isError ? (
        <p className="text-destructive text-sm">{apps.error.message}</p>
      ) : null}
      {apps.data?.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Ninguna aplicación conectada</EmptyTitle>
            <EmptyDescription>
              Cuando conectes Claude, Cursor u otra aplicación a Alina,
              aparecerá aquí.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {apps.data && apps.data.length > 0 ? (
        <ul className="space-y-2">
          {apps.data.map((app) => (
            <li
              className="bg-card rounded-surface ring-border shadow-surface flex items-center gap-3 p-3 ring-1"
              key={app.clientId}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{app.name}</p>
                <p className="text-muted-foreground text-xs">
                  Conectada el {dateFormatter.format(new Date(app.connectedAt))}
                  {app.lastUsedAt
                    ? ` · Último uso ${dateTimeFormatter.format(new Date(app.lastUsedAt))}`
                    : null}
                </p>
              </div>
              <Button
                disabled={revoke.isPending}
                onClick={() => revoke.mutate({ clientId: app.clientId })}
                variant="destructive"
              >
                Revocar
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </ResponsiveDialog>
  );
}
