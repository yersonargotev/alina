import type { AppRole } from "@alina/auth/permissions";
import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@alina/ui/components/dropdown-menu";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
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
  MoreVertical,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useState } from "react";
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

const ROLE_VARIANTS: Record<string, "default" | "destructive" | "secondary"> = {
  admin: "destructive",
  mesera: "default",
  cocina: "secondary",
  caja: "secondary",
};

// ── Dialog state types ─────────────────────────────────────────────────

type DialogState =
  | { type: "none" }
  | { type: "create" }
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

// ── Main component ─────────────────────────────────────────────────────

function AdminUsuarios() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { session } = Route.useRouteContext();
  const currentUserId = session?.user.id;

  const [dialog, setDialog] = useState<DialogState>({ type: "none" });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const usersQuery = useQuery(trpc.users.list.queryOptions());
  const users = (usersQuery.data ?? []) as UserRow[];

  const closeDialog = () => setDialog({ type: "none" });

  const invalidateUsers = () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.users.list.queryKey(),
    });
  };

  if (usersQuery.isLoading) {
    return <CardGridSkeleton cards={4} />;
  }

  return (
    <div className="p-3 md:p-4">
      <div className="mb-3 flex items-center justify-between md:mb-4">
        <h1 className="text-lg font-bold md:text-xl">Usuarios</h1>
        <Button onClick={() => setDialog({ type: "create" })} size="sm">
          <Plus aria-hidden="true" className="mr-1 size-4" />
          Crear Usuario
        </Button>
      </div>

      {users.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          No hay usuarios registrados
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {users.map((u) => (
            <UserCard
              currentUserId={currentUserId}
              key={u.id}
              onAction={(action) => setDialog(action)}
              user={u}
            />
          ))}
        </div>
      )}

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
    </div>
  );
}

// ── User card ──────────────────────────────────────────────────────────

function UserCard({
  user,
  currentUserId,
  onAction,
}: {
  currentUserId: string | undefined;
  onAction: (action: DialogState) => void;
  user: UserRow;
}) {
  const isCurrentUser = user.id === currentUserId;
  const isBanned = user.banned === true;
  const variant = ROLE_VARIANTS[user.role] ?? "secondary";
  const formattedDate = new Date(user.createdAt).toLocaleDateString("es-EC", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  return (
    <Card className={isBanned ? "opacity-60" : undefined}>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CardTitle className="text-sm">{user.name}</CardTitle>
            {isBanned && (
              <Badge variant="destructive">
                <Ban aria-hidden="true" className="mr-0.5 size-3" />
                Bloqueado
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant={variant}>
              {ROLE_LABELS[user.role] ?? user.role}
            </Badge>
            {!isCurrentUser && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      aria-label={`Acciones para ${user.name}`}
                      size="icon"
                      variant="ghost"
                    />
                  }
                >
                  <MoreVertical className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() => onAction({ type: "edit", user })}
                  >
                    <Pencil aria-hidden="true" className="mr-2 size-4" />
                    Editar
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onAction({ type: "resetPassword", user })}
                  >
                    <KeyRound aria-hidden="true" className="mr-2 size-4" />
                    Cambiar Contraseña
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {isBanned ? (
                    <DropdownMenuItem
                      onClick={() => onAction({ type: "unban", user })}
                    >
                      <ShieldCheck aria-hidden="true" className="mr-2 size-4" />
                      Desbloquear
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      onClick={() => onAction({ type: "ban", user })}
                    >
                      <Ban aria-hidden="true" className="mr-2 size-4" />
                      Bloquear
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={() => onAction({ type: "delete", user })}
                  >
                    <Trash2 aria-hidden="true" className="mr-2 size-4" />
                    Eliminar
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground mb-1 text-xs">{user.email}</p>
        <p className="text-muted-foreground mb-3 text-xs">
          Registrado: {formattedDate}
        </p>

        {isBanned && user.banReason ? (
          <p className="text-muted-foreground mb-1 text-xs italic">
            Razón: {user.banReason}
          </p>
        ) : null}
        {isBanned && user.banExpires ? (
          <p className="text-muted-foreground mb-3 text-xs italic">
            Expira:{" "}
            {new Date(user.banExpires).toLocaleDateString("es-EC", {
              year: "numeric",
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        ) : null}

        <div className="grid gap-1.5">
          <label className="text-xs font-medium" htmlFor={`role-${user.id}`}>
            Cambiar rol
          </label>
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
      </CardContent>
    </Card>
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
                setRole(value as AppRole);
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
