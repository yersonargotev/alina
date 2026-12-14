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
 * Individual table card with color-coded status indicator.
 */
function TableCard({ table, isSelected, onSelect }: TableCardProps) {
  const isFree = table.activeOrders === 0;

  return (
    <button
      aria-label={getTableAriaLabel(table)}
      aria-pressed={isSelected}
      className={cn(
        "bg-card shadow-surface rounded-surface flex min-h-11 flex-col items-center gap-2 border p-4 transition-[transform,box-shadow,border-color] duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100",
        "focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
        isFree ? "border-success-line" : "border-warning-line",
        isSelected && "ring-offset-background ring-brand ring-2 ring-offset-2"
      )}
      onClick={onSelect}
      type="button"
    >
      <span className="font-display text-3xl font-semibold">
        {table.number}
      </span>

      <span className="text-muted-foreground line-clamp-1 text-xs">
        {table.label ?? `Mesa ${table.number}`}
      </span>

      {table.capacity ? (
        <div className="text-muted-foreground flex items-center gap-1 text-xs">
          <Users aria-hidden="true" className="size-3" />
          <span>{table.capacity}</span>
        </div>
      ) : null}

      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-xs font-medium",
          isFree
            ? "bg-success-soft text-success"
            : "bg-warning-soft text-warning"
        )}
      >
        {getStatusLabel(table.activeOrders)}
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

  return (
    <div
      className={cn(
        "@container grid grid-cols-2 gap-3 @sm:grid-cols-3 @md:grid-cols-4 @lg:grid-cols-5",
        className
      )}
    >
      {tables.map((table) => (
        <TableCard
          isSelected={table.id === selectedTableId}
          key={table.id}
          onSelect={() => onTableSelect(table.id)}
          table={table}
        />
      ))}
    </div>
  );
}

export type { TableData, TableGridProps };
