type UserRole = "admin" | "caja" | "cocina" | "mesera";

const ROLE_HOME_PATHS: Record<UserRole, string> = {
  admin: "/admin",
  mesera: "/mesera",
  cocina: "/cocina",
  caja: "/caja",
};

const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Administrador",
  mesera: "Mesera",
  cocina: "Cocina",
  caja: "Caja",
};

/**
 * Returns the home path for a given role.
 * Falls back to "/dashboard" if the role is unknown.
 */
export const getRoleHomePath = (role: string): string => {
  return ROLE_HOME_PATHS[role as UserRole] ?? "/dashboard";
};

/**
 * Returns a human-readable label in Spanish for a given role.
 * Falls back to the raw role string if unknown.
 */
export const getRoleLabel = (role: string): string => {
  return ROLE_LABELS[role as UserRole] ?? role;
};
