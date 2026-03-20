import { Button } from "@pan-de-yuca/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@pan-de-yuca/ui/components/card";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";

import { getUser } from "@/functions/get-user";
import { getRoleHomePath, getRoleLabel } from "@/lib/role-navigation";
import { getPrivatePageHead } from "@/lib/seo";

export const Route = createFileRoute("/dashboard")({
  head: () => getPrivatePageHead("Dashboard", "/dashboard"),
  beforeLoad: async () => {
    const session = await getUser();

    if (!session) {
      throw redirect({ to: "/login" });
    }

    return { session };
  },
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
    navigate({ to: rolePath });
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
