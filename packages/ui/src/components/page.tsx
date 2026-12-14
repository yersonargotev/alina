import { cn } from "@alina/ui/lib/utils";
import type * as React from "react";

/** The content column every page sits in, inside the app shell */
function Page({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 md:p-8",
        className
      )}
      data-slot="page"
      {...props}
    />
  );
}

/**
 * Fraunces `h1`, a one-line description and the page's actions. The actions
 * wrap under the title on narrow screens.
 */
function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  className,
}: {
  actions?: React.ReactNode;
  className?: string;
  description?: React.ReactNode;
  /** Small line above the title, e.g. the date */
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-end justify-between gap-4",
        className
      )}
      data-slot="page-header"
    >
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-muted-foreground text-sm">{eyebrow}</p>
        ) : null}
        <h1 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">
          {title}
        </h1>
        {description ? (
          <p className="text-muted-foreground mt-1 text-sm text-pretty md:text-base">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export { Page, PageHeader };
