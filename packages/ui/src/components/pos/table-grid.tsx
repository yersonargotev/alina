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
        "flex min-h-11 flex-col items-center gap-2 rounded-lg border-2 p-4 transition-all",
        "focus-visible:ring-ring hover:shadow-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
        isFree
          ? "border-green-500/40 bg-green-500/10 hover:border-green-500/60 dark:bg-green-500/5"
          : "border-amber-500/40 bg-amber-500/10 hover:border-amber-500/60 dark:bg-amber-500/5",
        isSelected &&
          "ring-offset-background ring-2 ring-blue-500 ring-offset-2"
      )}
      onClick={onSelect}
      type="button"
    >
      <span className="text-2xl font-bold">{table.number}</span>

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
            ? "bg-green-500/20 text-green-700 dark:text-green-400"
            : "bg-amber-500/20 text-amber-700 dark:text-amber-400"
        )}
      >
        {getStatusLabel(table.activeOrders)}
      </span>
    </button>
  );
}

/**
 * Displays a grid of restaurant tables with color-coded status.
 * Free tables are green, occupied tables are amber, and the
 * selected table has a blue ring.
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
