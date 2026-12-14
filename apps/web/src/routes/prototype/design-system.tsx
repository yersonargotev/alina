/**
 * PROTOTYPE — throwaway. Lives on branch `prototype/design-system`, never on main.
 *
 * Question: which design-system direction (tokens for color, type, shape,
 * density, status and motion) fits Alina's pink / black / white brand?
 * Three directions on one route, switchable via `?variant=A|B|C`.
 */
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { PrototypeSwitcher } from "@/components/prototype-switcher";

import { DIRECTIONS } from "./-design-system/tokens";
import type { VariantKey } from "./-design-system/tokens";
import { VariantA } from "./-design-system/variant-a";
import { VariantB } from "./-design-system/variant-b";
import { VariantC } from "./-design-system/variant-c";

const KEYS: VariantKey[] = ["A", "B", "C"];

const FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..700&family=DM+Sans:opsz,wght@9..40,400..700&family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400..700&family=JetBrains+Mono:wght@400..700&family=Bricolage+Grotesque:opsz,wght@12..96,400..800&display=swap";

export const Route = createFileRoute("/prototype/design-system")({
  head: () => ({
    meta: [{ title: "PROTOTYPE · Design system Alina" }],
    links: [
      { rel: "preconnect", href: "https://fonts.gstatic.com" },
      { rel: "stylesheet", href: FONTS_URL },
    ],
  }),
  validateSearch: (
    search: Record<string, unknown>
  ): { variant: VariantKey } => ({
    variant: KEYS.includes(search.variant as VariantKey)
      ? (search.variant as VariantKey)
      : "A",
  }),
  component: DesignSystemPrototype,
});

function DesignSystemPrototype() {
  const { variant } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  return (
    <>
      {variant === "A" && <VariantA />}
      {variant === "B" && <VariantB />}
      {variant === "C" && <VariantC />}
      <PrototypeSwitcher
        current={variant}
        onChange={(key) =>
          navigate({
            search: { variant: key as VariantKey },
            replace: true,
          })
        }
        variants={KEYS.map((key) => ({ key, name: DIRECTIONS[key].name }))}
      />
    </>
  );
}
