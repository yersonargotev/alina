import { createFileRoute, redirect } from "@tanstack/react-router";

import { getRoleHomePath } from "@/lib/role-navigation";
import { getRedirectPageHead } from "@/lib/seo";
import { requireSession } from "@/lib/session";

export const Route = createFileRoute("/")({
  head: () => getRedirectPageHead(),
  beforeLoad: async () => {
    const session = await requireSession();
    const userRole = (session.user as { role?: string }).role ?? "mesera";
    throw redirect({ to: getRoleHomePath(userRole) });
  },
  component: IndexRedirect,
});

/**
 * Fallback component — should never render since beforeLoad always redirects.
 */
function IndexRedirect() {
  return (
    <div className="flex items-center justify-center p-8">
      <p className="text-muted-foreground text-sm">Redirigiendo...</p>
    </div>
  );
}
