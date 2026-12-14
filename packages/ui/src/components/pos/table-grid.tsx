import { ToneBadge, ToneDot } from "@alina/ui/components/data-list";
import { cn } from "@alina/ui/lib/utils";
import { Users } from "lucide-react";

interface TableData {
  activeOrders: number;
  capacity: number | null;
  id: string;
  label: string | null;
  number: number;
}

interface TableGridProps {
  className?: string;
  onTableSelect: (tableId: string) => void;
  selectedTableId?: string;
  tables: TableData[];
}

/**
 * Builds the aria-label string for a table card.
 */
const getTableAriaLabel = (table: TableData): string => {
  const name = table.label ?? `Mesa ${table.number}`;
  if (table.activeOrders === 0) {
    return `${name}, libre`;
  }
  const plural = table.activeOrders > 1 ? "s" : "";
  return `${name}, ${table.activeOrders} pedido${plural} activo${plural}`;
};

/**
 * Returns the status label for a table.
 */
const getStatusLabel = (activeOrders: number): string => {
  if (activeOrders === 0) {
    return "Libre";
  }
  const plural = activeOrders > 1 ? "s" : "";
  return `${activeOrders} pedido${plural}`;
};

interface TableCardProps {
  isSelected: boolean;
  onSelect: () => void;
  table: TableData;
}

/**
 * A large touch tile: the table number in Fraunces, its state as a tone badge,
 * and the label and capacity underneath.
 */
function TableCard({ table, isSelected, onSelect }: TableCardProps) {
  const isFree = table.activeOrders === 0;
  const tone = isFree ? "success" : "warning";

  return (
    <button
      aria-label={getTableAriaLabel(table)}
      aria-pressed={isSelected}
      className={cn(
        "bg-card shadow-surface rounded-surface hover:bg-accent/40 flex min-h-32 flex-col justify-between gap-4 border p-4 text-left transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100",
        "focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
        isFree ? "border-success-line" : "border-warning-line",
        isSelected && "ring-offset-background ring-brand ring-2 ring-offset-2"
      )}
      onClick={onSelect}
      type="button"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="font-display text-4xl leading-none font-semibold tabular-nums">
          {table.number}
        </span>
        <ToneBadge tone={tone}>
          <ToneDot tone={tone} />
          {getStatusLabel(table.activeOrders)}
        </ToneBadge>
      </span>

      <span className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
        <span className="line-clamp-1">
          {table.label ?? `Mesa ${table.number}`}
        </span>
        {table.capacity ? (
          <span className="flex shrink-0 items-center gap-1 tabular-nums">
            <Users aria-hidden="true" className="size-3.5" />
            {table.capacity}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/**
 * Displays a grid of restaurant tables with color-coded status.
 * Free tables use the success tone, occupied tables the warning tone,
 * and the selected table has a brand ring.
 */
export function TableGrid({
  tables,
  onTableSelect,
  selectedTableId,
  className,
}: TableGridProps) {
  if (tables.length === 0) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        No hay mesas configuradas
      </p>
    );
  }

  // The container wraps the grid: an element can't query its own width
  return (
    <div className={cn("@container", className)}>
      <div className="grid grid-cols-2 gap-3 @sm:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5 @6xl:grid-cols-6">
        {tables.map((table) => (
          <TableCard
            isSelected={table.id === selectedTableId}
            key={table.id}
            onSelect={() => onTableSelect(table.id)}
            table={table}
          />
        ))}
      </div>
    </div>
  );
}

export type { TableData, TableGridProps };
