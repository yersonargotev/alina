import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { TONE_CLASSES } from "@alina/ui/lib/tone";
import type { Tone } from "@alina/ui/lib/tone";
import { cn } from "@alina/ui/lib/utils";
import { ChevronRight, Search } from "lucide-react";
import type * as React from "react";

/**
 * Lists render as a table inside a surface on desktop (md+) and as cards on
 * mobile. The caller owns the data, filtering and search state; this owns the
 * layout: toolbar, table, cards, empty state and the "X de Y" footer.
 */

export interface DataListColumn<T> {
  align?: "left" | "right";
  cell: (row: T) => React.ReactNode;
  className?: string;
  header: React.ReactNode;
  /** Secondary columns drop out on narrower desktops */
  hideBelow?: "lg" | "xl";
  key: string;
}

export interface DataListFilterOption {
  count?: number;
  label: string;
  tone?: Tone;
  value: string;
}

const HIDE_BELOW = { lg: "hidden lg:table-cell", xl: "hidden xl:table-cell" };

/** What a row's mobile card shows */
export interface DataCardContent {
  amount?: React.ReactNode;
  badge?: React.ReactNode;
  /** Extra content under the card, such as inline actions */
  footer?: React.ReactNode;
  meta?: React.ReactNode;
  subtitle?: React.ReactNode;
  title: React.ReactNode;
}

export interface DataListRowAction<T> {
  /** Desktop button label, e.g. "Ver" */
  label: string;
  /** Mobile card footer label, e.g. "Ver detalle"; defaults to `label` */
  cardLabel?: string;
  onSelect: (row: T) => void;
}

export function DataList<T>({
  rows,
  rowKey,
  columns,
  card,
  rowAction,
  toolbar,
  empty,
  total,
  className,
  "aria-label": ariaLabel,
}: {
  "aria-label": string;
  card: (row: T) => DataCardContent;
  className?: string;
  columns: DataListColumn<T>[];
  /** Shown instead of the rows when there are none */
  empty: React.ReactNode;
  /** A ghost button on desktop rows; the whole row and card also trigger it */
  rowAction?: DataListRowAction<T>;
  rowKey: (row: T) => string;
  rows: T[];
  toolbar?: React.ReactNode;
  /** Rows before filtering, for the "X de Y" footer */
  total?: number;
}) {
  return (
    <div className={cn("flex flex-col gap-4", className)} data-slot="data-list">
      {toolbar}

      <div className="bg-card ring-border rounded-surface hidden overflow-clip shadow-sm ring-1 md:block">
        {rows.length === 0 ? (
          <div className="p-10">{empty}</div>
        ) : (
          <table aria-label={ariaLabel} className="w-full text-sm">
            <thead className="text-muted-foreground text-xs">
              <tr>
                {columns.map((column) => (
                  <th
                    className={cn(
                      "bg-muted border-border sticky top-0 z-10 h-11 border-b px-4 text-left font-medium whitespace-nowrap",
                      column.align === "right" && "text-right",
                      column.hideBelow && HIDE_BELOW[column.hideBelow]
                    )}
                    key={column.key}
                    scope="col"
                  >
                    {column.header}
                  </th>
                ))}
                {rowAction ? (
                  <th
                    className="bg-muted border-border sticky top-0 z-10 w-px border-b px-4"
                    scope="col"
                  >
                    <span className="sr-only">Acciones</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {rows.map((row) => (
                <tr
                  className={cn(
                    "h-14",
                    rowAction && "hover:bg-accent/40 cursor-pointer"
                  )}
                  key={rowKey(row)}
                  // Mouse convenience; the row's button is the keyboard path.
                  onClick={
                    rowAction ? () => rowAction.onSelect(row) : undefined
                  }
                >
                  {columns.map((column) => (
                    <td
                      className={cn(
                        "px-4",
                        column.align === "right" && "text-right tabular-nums",
                        column.hideBelow && HIDE_BELOW[column.hideBelow],
                        column.className
                      )}
                      key={column.key}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                  {rowAction ? (
                    <td className="px-3 text-right whitespace-nowrap">
                      <Button
                        onClick={(event) => {
                          event.stopPropagation();
                          rowAction.onSelect(row);
                        }}
                        size="sm"
                        variant="ghost"
                      >
                        {rowAction.label}
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-muted-foreground border-border border-t px-4 py-3 text-xs tabular-nums">
          {rows.length} de {total ?? rows.length}
        </p>
      </div>

      <div className="flex flex-col gap-3 md:hidden">
        {rows.length === 0 ? <div className="py-8">{empty}</div> : null}
        {rows.map((row) => (
          <DataCard
            {...card(row)}
            action={
              rowAction ? (rowAction.cardLabel ?? rowAction.label) : undefined
            }
            key={rowKey(row)}
            onClick={rowAction ? () => rowAction.onSelect(row) : undefined}
          />
        ))}
      </div>
    </div>
  );
}

/** Status pills with counts plus a search box, above a DataList */
export function DataListToolbar({
  filters,
  filter,
  onFilterChange,
  search,
  onSearchChange,
  searchPlaceholder = "Buscar…",
  searchLabel = "Buscar",
  filterLabel = "Filtrar por estado",
}: {
  filter?: string;
  filterLabel?: string;
  filters?: DataListFilterOption[];
  onFilterChange?: (value: string) => void;
  onSearchChange?: (value: string) => void;
  search?: string;
  searchLabel?: string;
  searchPlaceholder?: string;
}) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
      {filters && onFilterChange ? (
        <fieldset className="-mx-4 flex min-w-0 flex-1 [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
          <legend className="sr-only">{filterLabel}</legend>
          {filters.map((option) => {
            const active = option.value === filter;
            return (
              <button
                aria-pressed={active}
                className={cn(
                  "rounded-control flex h-11 shrink-0 items-center gap-2 border px-4 text-sm font-medium whitespace-nowrap transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100",
                  active
                    ? "bg-primary text-primary-foreground border-transparent"
                    : "border-border bg-card text-foreground hover:bg-accent"
                )}
                key={option.value}
                onClick={() => onFilterChange(option.value)}
                type="button"
              >
                {option.tone ? <ToneDot tone={option.tone} /> : null}
                {option.label}
                {option.count === undefined ? null : (
                  <span
                    className={cn(
                      "tabular-nums",
                      active ? "opacity-70" : "text-muted-foreground"
                    )}
                  >
                    {option.count}
                  </span>
                )}
              </button>
            );
          })}
        </fieldset>
      ) : null}
      {onSearchChange ? (
        <div className="relative lg:w-72 lg:shrink-0">
          <Search
            aria-hidden="true"
            className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2"
          />
          <Input
            aria-label={searchLabel}
            className="pl-10"
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            type="search"
            value={search ?? ""}
          />
        </div>
      ) : null}
    </div>
  );
}

/** The mobile rendering of a DataList row */
export function DataCard({
  title,
  badge,
  subtitle,
  meta,
  amount,
  action,
  onClick,
  footer,
}: DataCardContent & {
  action?: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-base leading-tight font-semibold">{title}</p>
        {badge}
      </div>
      {subtitle ? (
        <p className="text-muted-foreground line-clamp-2 text-sm">{subtitle}</p>
      ) : null}
      {meta || amount ? (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground min-w-0 truncate text-xs">
            {meta}
          </span>
          {amount ? (
            <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">
              {amount}
            </span>
          ) : null}
        </div>
      ) : null}
      {action ? (
        <span className="border-border mt-1 flex min-h-11 items-center justify-between border-t pt-2 text-sm font-medium">
          {action}
          <ChevronRight
            aria-hidden="true"
            className="text-muted-foreground size-4"
          />
        </span>
      ) : null}
      {footer}
    </>
  );
  const surface =
    "bg-card ring-border rounded-surface flex w-full flex-col gap-2 p-4 text-left shadow-sm ring-1";

  if (onClick) {
    return (
      <button
        className={cn(
          surface,
          "transition-transform duration-150 ease-out active:scale-[0.98] motion-reduce:active:scale-100"
        )}
        onClick={onClick}
        type="button"
      >
        {body}
      </button>
    );
  }
  return <div className={surface}>{body}</div>;
}

export function ToneDot({
  tone,
  className,
}: {
  className?: string;
  tone: Tone;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        TONE_CLASSES[tone].dot,
        className
      )}
    />
  );
}

export function ToneBadge({
  tone,
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
  tone: Tone;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
        TONE_CLASSES[tone].soft,
        TONE_CLASSES[tone].text,
        TONE_CLASSES[tone].line,
        className
      )}
    >
      {children}
    </span>
  );
}
