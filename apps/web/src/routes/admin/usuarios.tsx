import type { AppRole } from "@alina/auth/permissions";
import { Button } from "@alina/ui/components/button";
import {
  DataList,
  DataListToolbar,
  ToneBadge,
} from "@alina/ui/components/data-list";
import type {
  DataListColumn,
  DataListFilterOption,
} from "@alina/ui/components/data-list";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { Page, PageHeader } from "@alina/ui/components/page";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@alina/ui/components/select";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  Ban,
  KeyRound,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/usuarios")({
  component: AdminUsuarios,
});

const ROLES: AppRole[] = ["admin", "mesera", "cocina", "caja"];

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  mesera: "Mesera",
  cocina: "Cocina",
  caja: "Caja",
};

const roleLabel = (role: string) => ROLE_LABELS[role] ?? role;

const formatDate = (value: Date | string) =>
  new Date(value).toLocaleDateString("es-EC", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

const formatDateTime = (value: Date | string) =>
  new Date(value).toLocaleDateString("es-EC", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

// ── Dialog state types ─────────────────────────────────────────────────

type DialogState =
  | { type: "none" }
  | { type: "create" }
  | { type: "manage"; user: UserRow }
  | { type: "edit"; user: UserRow }
  | { type: "resetPassword"; user: UserRow }
  | { type: "delete"; user: UserRow }
  | { type: "changeRole"; user: UserRow; newRole: AppRole }
  | { type: "ban"; user: UserRow }
  | { type: "unban"; user: UserRow };

interface UserRow {
  banExpires: Date | string | null;
  banned: boolean | null;
  banReason: string | null;
  createdAt: Date | string;
  email: string;
  id: string;
  name: string;
  role: string;
}

/** "all", a role, or "banned" */
type UserFilter = "all" | "banned" | AppRole;

const matchesQuery = (user: UserRow, query: string) => {
  const needle = query.trim().toLowerCase();
  return (
    needle.length === 0 ||
    user.name.toLowerCase().includes(needle) ||
    user.email.toLowerCase().includes(needle)
  );
};

const matchesFilter = (user: UserRow, filter: UserFilter) => {
  if (filter === "all") {
    return true;
  }
  if (filter === "banned") {
    return user.banned === true;
  }
  return user.role === filter;
};

function UserStatusBadge({ user }: { user: UserRow }) {
  return user.banned === true ? (
    <ToneBadge tone="destructive">
      <Ban aria-hidden="true" className="size-3" />
      Bloqueado
    </ToneBadge>
  ) : (
    <ToneBadge tone="success">Activo</ToneBadge>
  );
}

const columnsFor = (
  currentUserId: string | undefined
): DataListColumn<UserRow>[] => [
  {
    key: "user",
    header: "Usuario",
    cell: (user) => (
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-medium">
          <span className="truncate">{user.name}</span>
          {user.id === currentUserId ? (
            <span className="text-muted-foreground shrink-0 text-xs font-normal">
              (tú)
            </span>
          ) : null}
        </p>
        <p className="text-muted-foreground truncate text-xs">{user.email}</p>
      </div>
    ),
  },
  {
    key: "role",
    header: "Rol",
    cell: (user) => (
      <span className="whitespace-nowrap">{roleLabel(user.role)}</span>
    ),
  },
  {
    key: "status",
    header: "Estado",
    cell: (user) => <UserStatusBadge user={user} />,
  },
  {
    key: "createdAt",
    header: "Registrado",
    hideBelow: "lg",
    cell: (user) => (
      <span className="text-muted-foreground whitespace-nowrap tabular-nums">
        {formatDate(user.createdAt)}
      </span>
    ),
  },
];

// ── Main component ─────────────────────────────────────────────────────

function AdminUsuarios() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { session } = Route.useRouteContext();
  const currentUserId = session?.user.id;

  const [dialog, setDialog] = useState<DialogState>({ type: "none" });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [filter, setFilter] = useState<UserFilter>("all");
  const [query, setQuery] = useState("");

  const usersQuery = useQuery(trpc.users.list.queryOptions());
  const users = useMemo(
    () => (usersQuery.data ?? []) as UserRow[],
    [usersQuery.data]
  );

  // Counts follow the search, so each pill says what clicking it would show
  const searched = useMemo(
    () => users.filter((user) => matchesQuery(user, query)),
    [users, query]
  );
  const visibleUsers = useMemo(
    () => searched.filter((user) => matchesFilter(user, filter)),
    [searched, filter]
  );
  const filters = useMemo<DataListFilterOption[]>(() => {
    const options: DataListFilterOption[] = [
      { value: "all", label: "Todos", count: searched.length },
      ...ROLES.map((role) => ({
        value: role,
        label: roleLabel(role),
        count: searched.filter((user) => user.role === role).length,
      })),
      {
        value: "banned",
        label: "Bloqueados",
        count: searched.filter((user) => user.banned === true).length,
        tone: "destructive",
      },
    ];
    // An empty pill is a dead click; keep it only while selected
    return options.filter(
      (option) =>
        option.value === "all" || option.count !== 0 || option.value === filter
    );
  }, [searched, filter]);
  const columns = useMemo(() => columnsFor(currentUserId), [currentUserId]);

  const closeDialog = () => setDialog({ type: "none" });

  const invalidateUsers = () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.users.list.queryKey(),
    });
  };

  const header = (
    <PageHeader
      actions={
        <Button onClick={() => setDialog({ type: "create" })}>
          <Plus aria-hidden="true" className="mr-1 size-4" />
          Nuevo usuario
        </Button>
      }
      description="Cuentas del personal, sus roles y su acceso."
      title="Usuarios"
    />
  );

  if (usersQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={4} />
      </Page>
    );
  }

  if (usersQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar los usuarios.
        </p>
      </Page>
    );
  }

  const hasFilters = query.trim().length > 0 || filter !== "all";
  // Read the managed user from the list so the dialog reflects refetches
  const managedUser =
    dialog.type === "manage"
      ? (users.find((user) => user.id === dialog.user.id) ?? dialog.user)
      : undefined;

  return (
    <Page>
      {header}

      <DataList
        aria-label="Usuarios"
        card={(user) => ({
          badge: <UserStatusBadge user={user} />,
          meta: `${roleLabel(user.role)} · Registrado ${formatDate(user.createdAt)}`,
          subtitle: user.email,
          title: user.id === currentUserId ? `${user.name} (tú)` : user.name,
        })}
        columns={columns}
        empty={
          <div className="text-center">
            <Users
              aria-hidden="true"
              className="text-muted-foreground mx-auto mb-3 size-10"
            />
            <p className="text-sm font-medium">
              {hasFilters
                ? "No hay usuarios que coincidan con los filtros"
                : "No hay usuarios registrados"}
            </p>
            {hasFilters ? (
              <p className="text-muted-foreground mt-1 text-sm">
                Prueba con otro rol, nombre o email.
              </p>
            ) : null}
          </div>
        }
        rowAction={{
          cardLabel: "Gestionar usuario",
          label: "Gestionar",
          onSelect: (user) => setDialog({ type: "manage", user }),
        }}
        rowKey={(user) => user.id}
        rows={visibleUsers}
        toolbar={
          <DataListToolbar
            filter={filter}
            filterLabel="Filtrar por rol o estado"
            filters={filters}
            onFilterChange={(value) => setFilter(value as UserFilter)}
            onSearchChange={setQuery}
            search={query}
            searchLabel="Buscar por nombre o email"
            searchPlaceholder="Nombre o email…"
          />
        }
        total={users.length}
      />

      {/* ── Manage user dialog ─────────────────────────────────────── */}
      {managedUser ? (
        <ManageUserDialog
          isCurrentUser={managedUser.id === currentUserId}
          onAction={setDialog}
          onClose={closeDialog}
          user={managedUser}
        />
      ) : null}

      {/* ── Create user dialog ─────────────────────────────────────── */}
      {dialog.type === "create" && (
        <CreateUserDialog
          isSubmitting={isSubmitting}
          onClose={closeDialog}
          onSubmit={async (data) => {
            setIsSubmitting(true);
            const { error } = await authClient.admin.createUser({
              email: data.email,
              password: data.password,
              name: data.name,
              role: data.role,
            });
            setIsSubmitting(false);
            if (error) {
              toast.error(`Error: ${error.message}`);
              return;
            }
            invalidateUsers();
            closeDialog();
            toast.success("Usuario creado");
          }}
        />
      )}

      {/* ── Edit user dialog ───────────────────────────────────────── */}
      {dialog.type === "edit" && (
        <EditUserDialog
          isSubmitting={isSubmitting}
          onClose={closeDialog}
          onSubmit={async (data) => {
            setIsSubmitting(true);
            const { error } = await authClient.admin.updateUser({
              userId: dialog.user.id,
              data: { name: data.name, email: data.email },
            });
            setIsSubmitting(false);
            if (error) {
              toast.error(`Error: ${error.message}`);
              return;
            }
            invalidateUsers();
            closeDialog();
            toast.success("Usuario actualizado");
          }}
          user={dialog.user}
        />
      )}

      {/* ── Reset password dialog ──────────────────────────────────── */}
      {dialog.type === "resetPassword" && (
        <ResetPasswordDialog
          isSubmitting={isSubmitting}
          onClose={closeDialog}
          onSubmit={async (newPassword) => {
            setIsSubmitting(true);
            const { error } = await authClient.admin.setUserPassword({
              userId: dialog.user.id,
              newPassword,
            });
            setIsSubmitting(false);
            if (error) {
              toast.error(`Error: ${error.message}`);
              return;
            }
            closeDialog();
            toast.success("Contraseña actualizada");
          }}
          userName={dialog.user.name}
        />
      )}

      {/* ── Change role dialog ─────────────────────────────────────── */}
      {dialog.type === "changeRole" && (
        <ChangeRoleDialog
          isSubmitting={isSubmitting}
          newRole={dialog.newRole}
          onClose={closeDialog}
          onSubmit={async () => {
            setIsSubmitting(true);
            const { error } = await authClient.admin.setRole({
              userId: dialog.user.id,
              role: dialog.newRole,
            });
            setIsSubmitting(false);
            if (error) {
              toast.error(`Error: ${error.message}`);
              return;
            }
            invalidateUsers();
            closeDialog();
            toast.success("Rol actualizado");
          }}
          user={dialog.user}
        />
      )}

      {/* ── Delete dialog ──────────────────────────────────────────── */}
      {dialog.type === "delete" && (
        <DeleteUserDialog
          isSubmitting={isSubmitting}
          onClose={closeDialog}
          onSubmit={async () => {
            setIsSubmitting(true);
            const { error } = await authClient.admin.removeUser({
              userId: dialog.user.id,
            });
            setIsSubmitting(false);
            if (error) {
              toast.error(`Error: ${error.message}`);
              return;
            }
            invalidateUsers();
            closeDialog();
            toast.success("Usuario eliminado");
          }}
          user={dialog.user}
        />
      )}

      {/* ── Ban dialog ─────────────────────────────────────────────── */}
      {dialog.type === "ban" && (
        <BanUserDialog
          isSubmitting={isSubmitting}
          onClose={closeDialog}
          onSubmit={async (banReason, banExpiresIn) => {
            setIsSubmitting(true);
            const { error } = await authClient.admin.banUser({
              userId: dialog.user.id,
              banReason: banReason || undefined,
              banExpiresIn: banExpiresIn || undefined,
            });
            setIsSubmitting(false);
            if (error) {
              toast.error(`Error: ${error.message}`);
              return;
            }
            invalidateUsers();
            closeDialog();
            toast.success("Usuario bloqueado");
          }}
          user={dialog.user}
        />
      )}

      {/* ── Unban dialog ───────────────────────────────────────────── */}
      {dialog.type === "unban" && (
        <UnbanUserDialog
          isSubmitting={isSubmitting}
          onClose={closeDialog}
          onSubmit={async () => {
            setIsSubmitting(true);
            const { error } = await authClient.admin.unbanUser({
              userId: dialog.user.id,
            });
            setIsSubmitting(false);
            if (error) {
              toast.error(`Error: ${error.message}`);
              return;
            }
            invalidateUsers();
            closeDialog();
            toast.success("Usuario desbloqueado");
          }}
          user={dialog.user}
        />
      )}
    </Page>
  );
}

// ── Manage user dialog ─────────────────────────────────────────────────

function ManageUserDialog({
  user,
  isCurrentUser,
  onAction,
  onClose,
}: {
  isCurrentUser: boolean;
  onAction: (action: DialogState) => void;
  onClose: () => void;
  user: UserRow;
}) {
  const isBanned = user.banned === true;

  return (
    <ResponsiveDialog
      description={user.email}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title={user.name}
    >
      <div className="space-y-5 py-2">
        <div className="space-y-1 text-sm">
          <div className="flex items-center gap-2">
            <UserStatusBadge user={user} />
            <span className="text-muted-foreground">
              Registrado: {formatDate(user.createdAt)}
            </span>
          </div>
          {isBanned && user.banReason ? (
            <p className="text-muted-foreground italic">
              Razón: {user.banReason}
            </p>
          ) : null}
          {isBanned && user.banExpires ? (
            <p className="text-muted-foreground italic">
              Expira: {formatDateTime(user.banExpires)}
            </p>
          ) : null}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor={`role-${user.id}`}>Cambiar rol</Label>
          <Select
            disabled={isCurrentUser}
            onValueChange={(newRole) => {
              if (newRole && newRole !== user.role) {
                onAction({
                  type: "changeRole",
                  user,
                  newRole: newRole as AppRole,
                });
              }
            }}
            value={user.role}
          >
            <SelectTrigger
              className="w-full"
              id={`role-${user.id}`}
              title={
                isCurrentUser ? "No puedes cambiar tu propio rol" : undefined
              }
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((role) => (
                <SelectItem key={role} value={role}>
                  {ROLE_LABELS[role]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {isCurrentUser ? (
            <p className="text-muted-foreground text-xs italic">
              No puedes cambiar tu propio rol
            </p>
          ) : null}
        </div>

        {isCurrentUser ? null : (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              onClick={() => onAction({ type: "edit", user })}
              variant="outline"
            >
              <Pencil aria-hidden="true" className="mr-1 size-4" />
              Editar
            </Button>
            <Button
              onClick={() => onAction({ type: "resetPassword", user })}
              variant="outline"
            >
              <KeyRound aria-hidden="true" className="mr-1 size-4" />
              Cambiar Contraseña
            </Button>
            {isBanned ? (
              <Button
                onClick={() => onAction({ type: "unban", user })}
                variant="outline"
              >
                <ShieldCheck aria-hidden="true" className="mr-1 size-4" />
                Desbloquear
              </Button>
            ) : (
              <Button
                onClick={() => onAction({ type: "ban", user })}
                variant="outline"
              >
                <Ban aria-hidden="true" className="mr-1 size-4" />
                Bloquear
              </Button>
            )}
            <Button
              onClick={() => onAction({ type: "delete", user })}
              variant="destructive"
            >
              <Trash2 aria-hidden="true" className="mr-1 size-4" />
              Eliminar
            </Button>
          </div>
        )}
      </div>
    </ResponsiveDialog>
  );
}

// ── Create user dialog ─────────────────────────────────────────────────

function CreateUserDialog({
  onClose,
  onSubmit,
  isSubmitting,
}: {
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (data: {
    email: string;
    name: string;
    password: string;
    role: AppRole;
  }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<AppRole>("mesera");

  const canSubmit =
    name.trim().length >= 2 &&
    email.includes("@") &&
    password.length >= 8 &&
    !isSubmitting;

  const handleSubmit = () => {
    if (!canSubmit) {
      return;
    }
    void onSubmit({ name: name.trim(), email: email.trim(), password, role });
  };

  const footer = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
      <Button className="w-full sm:w-auto" onClick={onClose} variant="outline">
        Cancelar
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={!canSubmit}
        onClick={handleSubmit}
      >
        <UserPlus aria-hidden="true" className="mr-1 size-4" />
        {isSubmitting ? "Creando..." : "Crear Usuario"}
      </Button>
    </div>
  );

  return (
    <ResponsiveDialog
      description="Ingresa los datos del nuevo usuario"
      footer={footer}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title="Crear Usuario"
    >
      <div className="space-y-4 py-2">
        <div className="space-y-2">
          <Label htmlFor="create-name">Nombre</Label>
          <Input
            id="create-name"
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre completo"
            value={name}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="create-email">Email</Label>
          <Input
            id="create-email"
            onChange={(e) => setEmail(e.target.value)}
            placeholder="correo@ejemplo.com"
            type="email"
            value={email}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="create-password">Contraseña</Label>
          <Input
            id="create-password"
            minLength={8}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mínimo 8 caracteres"
            type="password"
            value={password}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="create-role">Rol</Label>
          <Select
            onValueChange={(value) => {
              if (value) {
                setRole(value);
              }
            }}
            value={role}
          >
            <SelectTrigger className="w-full" id="create-role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

// ── Edit user dialog ───────────────────────────────────────────────────

function EditUserDialog({
  user,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (data: { email: string; name: string }) => Promise<void>;
  user: UserRow;
}) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);

  const canSubmit =
    name.trim().length >= 2 && email.includes("@") && !isSubmitting;

  const handleSubmit = () => {
    if (!canSubmit) {
      return;
    }
    void onSubmit({ name: name.trim(), email: email.trim() });
  };

  const footer = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
      <Button className="w-full sm:w-auto" onClick={onClose} variant="outline">
        Cancelar
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={!canSubmit}
        onClick={handleSubmit}
      >
        {isSubmitting ? "Guardando..." : "Guardar"}
      </Button>
    </div>
  );

  return (
    <ResponsiveDialog
      description={`Editar información de ${user.name}`}
      footer={footer}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title="Editar Usuario"
    >
      <div className="space-y-4 py-2">
        <div className="space-y-2">
          <Label htmlFor="edit-name">Nombre</Label>
          <Input
            id="edit-name"
            onChange={(e) => setName(e.target.value)}
            value={name}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="edit-email">Email</Label>
          <Input
            id="edit-email"
            onChange={(e) => setEmail(e.target.value)}
            type="email"
            value={email}
          />
        </div>
      </div>
    </ResponsiveDialog>
  );
}

// ── Reset password dialog ──────────────────────────────────────────────

function ResetPasswordDialog({
  userName,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (newPassword: string) => Promise<void>;
  userName: string;
}) {
  const [password, setPassword] = useState("");

  const canSubmit = password.length >= 8 && !isSubmitting;

  const handleSubmit = () => {
    if (!canSubmit) {
      return;
    }
    void onSubmit(password);
  };

  const footer = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
      <Button className="w-full sm:w-auto" onClick={onClose} variant="outline">
        Cancelar
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={!canSubmit}
        onClick={handleSubmit}
      >
        {isSubmitting ? "Guardando..." : "Cambiar Contraseña"}
      </Button>
    </div>
  );

  return (
    <ResponsiveDialog
      description={`Nueva contraseña para ${userName}`}
      footer={footer}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title="Cambiar Contraseña"
    >
      <div className="space-y-4 py-2">
        <div className="space-y-2">
          <Label htmlFor="reset-password">Nueva Contraseña</Label>
          <Input
            id="reset-password"
            minLength={8}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mínimo 8 caracteres"
            type="password"
            value={password}
          />
        </div>
      </div>
    </ResponsiveDialog>
  );
}

// ── Change role confirmation dialog ────────────────────────────────────

function ChangeRoleDialog({
  user,
  newRole,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  isSubmitting: boolean;
  newRole: AppRole;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  user: UserRow;
}) {
  const footer = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
      <Button className="w-full sm:w-auto" onClick={onClose} variant="outline">
        Cancelar
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={isSubmitting}
        onClick={onSubmit}
      >
        {isSubmitting ? "Guardando..." : "Confirmar"}
      </Button>
    </div>
  );

  return (
    <ResponsiveDialog
      description={`Cambiar el rol de ${user.name} de "${ROLE_LABELS[user.role] ?? user.role}" a "${ROLE_LABELS[newRole]}".`}
      footer={footer}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title="Confirmar cambio de rol"
    >
      <p className="text-muted-foreground text-sm">
        Esta acción cambiará los permisos del usuario en el sistema.
      </p>
    </ResponsiveDialog>
  );
}

// ── Delete user dialog ─────────────────────────────────────────────────

function DeleteUserDialog({
  user,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  user: UserRow;
}) {
  const footer = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
      <Button className="w-full sm:w-auto" onClick={onClose} variant="outline">
        Cancelar
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={isSubmitting}
        onClick={onSubmit}
        variant="destructive"
      >
        <Trash2 aria-hidden="true" className="mr-1 size-4" />
        {isSubmitting ? "Eliminando..." : "Eliminar"}
      </Button>
    </div>
  );

  return (
    <ResponsiveDialog
      description={`¿Estás seguro de que quieres eliminar a ${user.name}? Esta acción no se puede deshacer.`}
      footer={footer}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title="Eliminar Usuario"
    >
      <p className="text-muted-foreground text-sm">
        Se eliminarán la cuenta, sesiones y datos de acceso del usuario.
      </p>
    </ResponsiveDialog>
  );
}

// ── Ban duration presets (in seconds) ──────────────────────────────────

const BAN_DURATION_PRESETS = [
  { label: "Permanente", value: 0 },
  { label: "1 hora", value: 60 * 60 },
  { label: "24 horas", value: 60 * 60 * 24 },
  { label: "7 días", value: 60 * 60 * 24 * 7 },
  { label: "30 días", value: 60 * 60 * 24 * 30 },
] as const;

// ── Ban user dialog ────────────────────────────────────────────────────

function BanUserDialog({
  user,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (banReason: string, banExpiresIn: number) => Promise<void>;
  user: UserRow;
}) {
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState(0);

  const footer = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
      <Button className="w-full sm:w-auto" onClick={onClose} variant="outline">
        Cancelar
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={isSubmitting}
        onClick={() => onSubmit(reason, duration)}
        variant="destructive"
      >
        <Ban aria-hidden="true" className="mr-1 size-4" />
        {isSubmitting ? "Bloqueando..." : "Bloquear"}
      </Button>
    </div>
  );

  return (
    <ResponsiveDialog
      description={`Bloquear a ${user.name} impedirá que inicie sesión.`}
      footer={footer}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title="Bloquear Usuario"
    >
      <div className="space-y-4 py-2">
        <div className="space-y-2">
          <Label htmlFor="ban-reason">Razón (opcional)</Label>
          <Input
            id="ban-reason"
            onChange={(e) => setReason(e.target.value)}
            placeholder="Motivo del bloqueo"
            value={reason}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ban-duration">Duración</Label>
          <Select
            onValueChange={(value) => {
              if (value) {
                setDuration(Number(value));
              }
            }}
            value={String(duration)}
          >
            <SelectTrigger className="w-full" id="ban-duration">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BAN_DURATION_PRESETS.map((preset) => (
                <SelectItem key={preset.value} value={String(preset.value)}>
                  {preset.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

// ── Unban user dialog ──────────────────────────────────────────────────

function UnbanUserDialog({
  user,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  user: UserRow;
}) {
  const footer = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
      <Button className="w-full sm:w-auto" onClick={onClose} variant="outline">
        Cancelar
      </Button>
      <Button
        className="w-full sm:w-auto"
        disabled={isSubmitting}
        onClick={onSubmit}
      >
        <ShieldCheck aria-hidden="true" className="mr-1 size-4" />
        {isSubmitting ? "Desbloqueando..." : "Desbloquear"}
      </Button>
    </div>
  );

  return (
    <ResponsiveDialog
      description={`¿Desbloquear a ${user.name}? Podrá iniciar sesión nuevamente.`}
      footer={footer}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title="Desbloquear Usuario"
    >
      {user.banReason ? (
        <p className="text-muted-foreground text-sm">
          Razón del bloqueo: <em>{user.banReason}</em>
        </p>
      ) : (
        <p className="text-muted-foreground text-sm">
          El usuario será desbloqueado inmediatamente.
        </p>
      )}
    </ResponsiveDialog>
  );
}
