import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";

import Loader from "@/components/loader";
import SignInForm from "@/components/sign-in-form";
import { authClient } from "@/lib/auth-client";
import { getRoleLabel } from "@/lib/role-navigation";
import { getPrivatePageHead } from "@/lib/seo";

export const Route = createFileRoute("/device")({
  head: () => getPrivatePageHead("Conectar dispositivo", "/device"),
  validateSearch: z.object({ user_code: z.string().optional() }),
  component: DevicePage,
});

/**
 * Where a person approves the code the alina CLI shows (OAuth device
 * authorization grant). Opening it with the code binds that request to the
 * signed-in person; only they can then approve or deny it.
 */
function DevicePage() {
  const { user_code: userCode } = Route.useSearch();
  const session = authClient.useSession();

  if (session.isPending) {
    return <Loader />;
  }
  if (!session.data) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col p-4 pt-10 md:pt-16">
        <p className="text-muted-foreground text-center text-sm text-pretty">
          Inicia sesión para conectar la terminal a tu cuenta.
        </p>
        <SignInForm
          onSignedIn={() => {
            void session.refetch();
          }}
        />
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-md flex-col p-4 pt-10 md:pt-16">
      {userCode ? (
        <DeviceRequest
          role={(session.data.user as { role?: string }).role}
          userCode={userCode}
        />
      ) : (
        <CodeForm />
      )}
    </div>
  );
}

function CodeForm() {
  const navigate = useNavigate({ from: "/device" });
  const [code, setCode] = useState("");
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            Conectar dispositivo
          </h1>
        </CardTitle>
        <CardDescription className="text-sm text-pretty">
          Escribe el código que muestra la terminal.
        </CardDescription>
      </CardHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void navigate({ search: { user_code: code.trim().toUpperCase() } });
        }}
      >
        <CardContent className="space-y-2">
          <Label htmlFor="user-code">Código</Label>
          <Input
            autoComplete="off"
            id="user-code"
            onChange={(event) => setCode(event.target.value)}
            value={code}
          />
        </CardContent>
        <CardFooter className="flex justify-end pt-4">
          <Button disabled={code.trim() === ""} type="submit">
            Continuar
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

const errorMessage = (error: { message?: string; statusText?: string }) =>
  error.message ?? error.statusText ?? "Error inesperado";

function DeviceRequest({
  userCode,
  role,
}: {
  userCode: string;
  role: string | null | undefined;
}) {
  const request = useQuery({
    queryKey: ["device-request", userCode],
    // Looking the code up claims it for the signed-in person.
    queryFn: async () => {
      const { data, error } = await authClient.device({
        query: { user_code: userCode },
      });
      if (error) {
        throw new Error(errorMessage(error));
      }
      return data;
    },
    retry: false,
  });
  const clientId = request.data?.client_id ?? null;
  const client = useQuery({
    queryKey: ["oauth-client", clientId],
    enabled: clientId !== null,
    queryFn: async () => {
      const { data, error } = await authClient.oauth2.publicClient({
        query: { client_id: clientId ?? "" },
      });
      if (error) {
        throw new Error(errorMessage(error));
      }
      return data;
    },
  });
  const decide = useMutation({
    mutationFn: async (accept: boolean) => {
      const { error } = accept
        ? await authClient.device.approve({ userCode })
        : await authClient.device.deny({ userCode });
      if (error) {
        throw new Error(errorMessage(error));
      }
      return accept;
    },
  });

  if (request.isPending || (clientId !== null && client.isPending)) {
    return <Loader />;
  }

  const name = client.data?.client_name ?? "Una aplicación";
  let description = `${name} quiere acceder a Alina en tu nombre.`;
  if (request.isError) {
    description = `No pudimos usar el código: ${request.error.message}`;
  } else if (decide.data === true) {
    description = "Listo. Vuelve a la terminal para continuar.";
  } else if (decide.data === false) {
    description = "Rechazaste la conexión. Puedes cerrar esta página.";
  } else if (request.data?.status !== "pending") {
    description = "Este código ya se usó. Pide uno nuevo en la terminal.";
  }
  const canDecide =
    !request.isError &&
    request.data?.status === "pending" &&
    decide.data === undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            Conectar {name}
          </h1>
        </CardTitle>
        <CardDescription className="text-sm text-pretty">
          {description}
        </CardDescription>
      </CardHeader>
      {canDecide ? (
        <CardContent className="space-y-3 text-sm">
          <p>
            Comprueba que la terminal muestra el código{" "}
            <span className="text-foreground font-mono font-medium">
              {userCode}
            </span>
            .
          </p>
          <p>
            Podrá hacer lo mismo que tú
            {role ? ` con tu rol de ${getRoleLabel(role)}` : ""}, y lo que haga
            quedará registrado a tu nombre.
          </p>
          {decide.isError ? (
            <p className="text-destructive">{decide.error.message}</p>
          ) : null}
        </CardContent>
      ) : null}
      {canDecide ? (
        <CardFooter className="flex flex-wrap justify-end gap-2">
          <Button
            disabled={decide.isPending}
            onClick={() => decide.mutate(false)}
            variant="outline"
          >
            Rechazar
          </Button>
          <Button
            disabled={decide.isPending}
            onClick={() => decide.mutate(true)}
          >
            Permitir
          </Button>
        </CardFooter>
      ) : null}
    </Card>
  );
}
