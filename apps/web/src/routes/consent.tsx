import { useMutation } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useSyncExternalStore } from "react";
import { toast } from "sonner";

import {
  ConnectCard,
  ConnectDecision,
  errorMessage,
  useOAuthClient,
} from "@/components/connect-app";
import Loader from "@/components/loader";
import { authClient } from "@/lib/auth-client";
import { getPrivatePageHead } from "@/lib/seo";

export const Route = createFileRoute("/consent")({
  head: () => getPrivatePageHead("Autorizar aplicación", "/consent"),
  component: ConsentPage,
});

const hostOf = (value: string | null) => {
  if (!value) {
    return null;
  }
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
};

/**
 * The OAuth authorization request this page was sent with. Better Auth
 * signed it; the auth client sends it back with the decision.
 */
const noSubscription = () => () => {
  // The page's own query never changes while it is open.
};
const useAuthorizationRequest = () => {
  const search = useSyncExternalStore(
    noSubscription,
    () => window.location.search,
    () => null
  );
  return useMemo(
    () => (search === null ? null : new URLSearchParams(search)),
    [search]
  );
};

function ConsentPage() {
  const query = useAuthorizationRequest();
  const clientId = query?.get("client_id") ?? null;
  const session = authClient.useSession();
  const client = useOAuthClient(clientId);
  const decide = useMutation({
    mutationFn: async (accept: boolean) => {
      const { data, error } = await authClient.oauth2.consent({ accept });
      if (error) {
        throw new Error(errorMessage(error));
      }
      return data;
    },
    // The auth client follows the redirect back to the application.
    onError: (error) => toast.error(error.message),
  });

  if (query === null || client.isPending || session.isPending) {
    return <Loader />;
  }

  const name = client.data?.client_name ?? "Una aplicación";
  const returnsTo = hostOf(query.get("redirect_uri"));

  return (
    <div className="mx-auto flex w-full max-w-md flex-col p-4 pt-10 md:pt-16">
      <ConnectCard
        description={
          client.isError
            ? "No pudimos identificar la aplicación. Vuelve a conectarla desde donde la estabas usando."
            : `${name} quiere acceder a Alina en tu nombre.`
        }
        title={`Conectar ${name}`}
      >
        {client.isError ? null : (
          <ConnectDecision
            declineLabel="Cancelar"
            onDecide={(accept) => decide.mutate(accept)}
            pending={decide.isPending}
            role={session.data?.user.role}
          >
            {returnsTo ? (
              <p className="text-muted-foreground">
                Al terminar volverás a{" "}
                <span className="text-foreground font-medium">{returnsTo}</span>
                .
              </p>
            ) : null}
            <p className="text-muted-foreground">
              El nombre lo declara la propia aplicación. Autorízala solo si
              acabas de conectarla tú.
            </p>
          </ConnectDecision>
        )}
      </ConnectCard>
    </div>
  );
}
