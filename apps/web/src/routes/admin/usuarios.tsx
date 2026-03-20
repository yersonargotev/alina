import { Badge } from "@pan-de-yuca/ui/components/badge";
import { Button } from "@pan-de-yuca/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@pan-de-yuca/ui/components/card";
import { ResponsiveDialog } from "@pan-de-yuca/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@pan-de-yuca/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/usuarios")({
  component: AdminUsuarios,
});

const ROLES = ["admin", "mesera", "cocina", "caja"] as const;
type RoleType = (typeof ROLES)[number];

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  mesera: "Mesera",
  cocina: "Cocina",
  caja: "Caja",
};

const ROLE_VARIANTS: Record<string, "default" | "destructive" | "secondary"> = {
  admin: "destructive",
  mesera: "default",
  cocina: "secondary",
  caja: "secondary",
};

interface PendingChange {
  newRole: RoleType;
  newRoleLabel: string;
  oldRoleLabel: string;
  userId: string;
  userName: string;
}

function AdminUsuarios() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { session } = Route.useRouteContext();

  const currentUserId = session?.user.id;
  const [pendingChange, setPendingChange] = useState<PendingChange | null>(
    null
  );

  const usersQuery = useQuery(trpc.users.list.queryOptions());
  const users = usersQuery.data ?? [];

  const invalidateUsers = () => {
    queryClient.invalidateQueries({
      queryKey: trpc.users.list.queryKey(),
    });
  };

  const updateRole = useMutation(
    trpc.users.updateRole.mutationOptions({
      onSuccess: () => {
        invalidateUsers();
        setPendingChange(null);
        toast.success("Rol actualizado");
      },
      onError: (error) => {
        setPendingChange(null);
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const handleConfirmChange = () => {
    if (!pendingChange) {
      return;
    }
    updateRole.mutate({
      userId: pendingChange.userId,
      role: pendingChange.newRole,
    });
  };

  if (usersQuery.isLoading) {
    return <CardGridSkeleton cards={4} />;
  }

  const confirmFooter = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
      <Button
        className="w-full sm:w-auto"
        onClick={() => setPendingChange(null)}
        variant="outline"
      >
        Cancelar
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={updateRole.isPending}
        onClick={handleConfirmChange}
      >
        {updateRole.isPending ? "Guardando..." : "Confirmar"}
      </Button>
    </div>
  );

  return (
    <div className="p-3 md:p-4">
      <div className="mb-3 flex items-center justify-between md:mb-4">
        <h1 className="font-bold text-lg md:text-xl">Usuarios</h1>
      </div>

      {users.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No hay usuarios registrados
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {users.map((u) => (
            <UserCard
              currentUserId={currentUserId}
              isUpdating={updateRole.isPending}
              key={u.id}
              onRoleChange={(newRole) =>
                setPendingChange({
                  userId: u.id,
                  userName: u.name,
                  newRole,
                  oldRoleLabel: ROLE_LABELS[u.role] ?? u.role,
                  newRoleLabel: ROLE_LABELS[newRole] ?? newRole,
                })
              }
              user={u}
            />
          ))}
        </div>
      )}

      <ResponsiveDialog
        description={
          pendingChange
            ? `Cambiar el rol de ${pendingChange.userName} de "${pendingChange.oldRoleLabel}" a "${pendingChange.newRoleLabel}".`
            : ""
        }
        footer={confirmFooter}
        onOpenChange={(open) => {
          if (!open) {
            setPendingChange(null);
          }
        }}
        open={pendingChange !== null}
        title="Confirmar cambio de rol"
      >
        <p className="text-muted-foreground text-sm">
          Esta accion cambiara los permisos del usuario en el sistema.
        </p>
      </ResponsiveDialog>
    </div>
  );
}

/**
 * Individual user card extracted to reduce cognitive complexity.
 */
function UserCard({
  user,
  currentUserId,
  onRoleChange,
  isUpdating,
}: {
  currentUserId: string | undefined;
  isUpdating: boolean;
  onRoleChange: (role: RoleType) => void;
  user: {
    createdAt: Date | string;
    email: string;
    id: string;
    name: string;
    role: string;
  };
}) {
  const isCurrentUser = user.id === currentUserId;

  const handleRoleChange = (newRole: string) => {
    if (newRole === user.role) {
      return;
    }
    onRoleChange(newRole as RoleType);
  };

  const variant = ROLE_VARIANTS[user.role] ?? "secondary";
  const formattedDate = new Date(user.createdAt).toLocaleDateString("es-EC", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm">{user.name}</CardTitle>
          <Badge variant={variant}>{ROLE_LABELS[user.role] ?? user.role}</Badge>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-1 text-muted-foreground text-xs">{user.email}</p>
        <p className="mb-3 text-muted-foreground text-xs">
          Registrado: {formattedDate}
        </p>

        <div className="grid gap-1.5">
          <label className="font-medium text-xs" htmlFor={`role-${user.id}`}>
            Cambiar rol
          </label>
          <select
            className="h-9 min-h-11 w-full rounded-none border border-input bg-transparent px-2.5 py-1 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isCurrentUser || isUpdating}
            id={`role-${user.id}`}
            onChange={(e) => handleRoleChange(e.target.value)}
            title={
              isCurrentUser ? "No puedes cambiar tu propio rol" : undefined
            }
            value={user.role}
          >
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
          {isCurrentUser ? (
            <p className="text-muted-foreground text-xs italic">
              No puedes cambiar tu propio rol
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
