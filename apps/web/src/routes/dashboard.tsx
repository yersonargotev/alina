import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { getRoleHomePath, getRoleLabel } from "@/lib/role-navigation";
import { getPrivatePageHead } from "@/lib/seo";
import { requireSession } from "@/lib/session";

export const Route = createFileRoute("/dashboard")({
  head: () => getPrivatePageHead("Dashboard", "/dashboard"),
  beforeLoad: async () => ({ session: await requireSession() }),
  component: DashboardComponent,
});

function DashboardComponent() {
  const { session } = Route.useRouteContext();
  const navigate = useNavigate();

  const userRole =
    (session?.user as { role?: string } | undefined)?.role ?? "mesera";
  const rolePath = getRoleHomePath(userRole);
  const roleLabel = getRoleLabel(userRole);

  const handleGoToRole = () => {
    void navigate({ to: rolePath });
  };

  return (
    <div className="flex items-center justify-center p-8">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Bienvenido, {session?.user.name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground text-sm">
            Tu rol es: <strong>{roleLabel}</strong>
          </p>
          <Button className="w-full" onClick={handleGoToRole}>
            Ir a {roleLabel}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
