import {
  Empty,
  EmptyDescription,
  EmptyHeader,
} from "@alina/ui/components/empty";
import { formatPrice } from "@alina/ui/lib/utils";

interface PriceHistoryEntry {
  actorId: string | null;
  currency: string;
  effectiveAt: Date | string;
  id: string;
  modifierId: string | null;
  newAmount: number;
  previousAmount: number | null;
  reason: string | null;
  recordedAt: Date | string;
  subjectName: string;
}

const dateFormatter = new Intl.DateTimeFormat("es", {
  dateStyle: "medium",
  timeStyle: "long",
});

export function PriceHistoryEntries({
  entries,
}: {
  entries: PriceHistoryEntry[];
}) {
  if (entries.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyDescription>No hay precios registrados.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <ol className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
      {entries.map((entry) => (
        <li
          className="flex flex-col gap-2 rounded-sm border p-3 text-sm"
          key={entry.id}
        >
          <p className="font-medium">
            {entry.modifierId === null ? "Producto" : "Opción"}:{" "}
            {entry.subjectName}
          </p>
          <dl className="grid gap-1">
            {entry.previousAmount === null ? null : (
              <div>
                <dt className="inline">Precio anterior: </dt>
                <dd className="inline">
                  {formatPrice(entry.previousAmount)} {entry.currency}
                </dd>
              </div>
            )}
            <div>
              <dt className="inline">
                {entry.previousAmount === null
                  ? "Precio inicial registrado: "
                  : "Precio nuevo: "}
              </dt>
              <dd className="inline">
                {formatPrice(entry.newAmount)} {entry.currency}
              </dd>
            </div>
            <div className="break-all">
              <dt className="inline">Responsable (ID): </dt>
              <dd className="inline">{entry.actorId ?? "Migración"}</dd>
            </div>
            <div>
              <dt className="inline">Vigente desde: </dt>
              <dd className="inline">
                <time dateTime={new Date(entry.effectiveAt).toISOString()}>
                  {dateFormatter.format(new Date(entry.effectiveAt))}
                </time>
              </dd>
            </div>
            <div>
              <dt className="inline">Registrado el: </dt>
              <dd className="inline">
                <time dateTime={new Date(entry.recordedAt).toISOString()}>
                  {dateFormatter.format(new Date(entry.recordedAt))}
                </time>
              </dd>
            </div>
            <div className="break-words">
              <dt className="inline">Motivo: </dt>
              <dd className="inline">
                {entry.reason ?? "Sin motivo registrado"}
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ol>
  );
}
