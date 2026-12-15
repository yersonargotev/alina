import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { authClient } from "@/lib/auth-client";
import { getRoleLabel } from "@/lib/role-navigation";

/** The text of an auth client error */
export const errorMessage = (error: {
  message?: string;
  statusText?: string;
}) => error.message ?? error.statusText ?? "Error inesperado";

/** The public details of the OAuth client asking to connect */
export const useOAuthClient = (clientId: string | null) =>
  useQuery({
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

/** The card a page asking the person to connect an app is built on */
export function ConnectCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            {title}
          </h1>
        </CardTitle>
        <CardDescription className="text-sm text-pretty">
          {description}
        </CardDescription>
      </CardHeader>
      {children}
    </Card>
  );
}

/**
 * What connecting the app means for the person, the page's own details
 * (`children`), and the buttons to allow or decline it.
 */
export function ConnectDecision({
  role,
  declineLabel,
  pending,
  onDecide,
  children,
}: {
  role: string | null | undefined;
  declineLabel: string;
  pending: boolean;
  onDecide: (accept: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <>
      <CardContent className="space-y-3 text-sm">
        <p>
          Podrá hacer lo mismo que tú
          {role ? ` con tu rol de ${getRoleLabel(role)}` : ""}, y lo que haga
          quedará registrado a tu nombre.
        </p>
        {children}
      </CardContent>
      <CardFooter className="flex flex-wrap justify-end gap-2">
        <Button
          disabled={pending}
          onClick={() => onDecide(false)}
          variant="outline"
        >
          {declineLabel}
        </Button>
        <Button disabled={pending} onClick={() => onDecide(true)}>
          Permitir
        </Button>
      </CardFooter>
    </>
  );
}
