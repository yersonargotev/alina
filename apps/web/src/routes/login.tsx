import { createFileRoute } from "@tanstack/react-router";

import SignInForm from "@/components/sign-in-form";
import { getLoginHead } from "@/lib/seo";

export const Route = createFileRoute("/login")({
  head: () => getLoginHead(),
  component: RouteComponent,
});

function RouteComponent() {
  return <SignInForm />;
}
