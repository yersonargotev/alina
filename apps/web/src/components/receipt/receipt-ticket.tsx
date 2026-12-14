import { formatPrice } from "@alina/ui/lib/utils";

import {
  formatReceiptDateTime,
  itemLineTotal,
  paymentMethodLabel,
  shortOrderId,
} from "./format-receipt";

export interface ReceiptOrderModifier {
  name: string;
  priceDelta: number;
}

export interface ReceiptOrderItem {
  id: string;
  modifiers: ReceiptOrderModifier[];
  product: { name: string };
  quantity: number;
  unitPrice: number;
}

export interface ReceiptOrder {
  cashier?: { name: string } | null;
  createdAt: Date | string;
  id: string;
  items: ReceiptOrderItem[];
  paymentMethod?: string | null;
  table: { label: string | null; number: number };
  totalAmount?: number | null;
  waitress: { name: string };
}

export interface ReceiptSettings {
  address?: string;
  businessName?: string;
  footer?: string;
  phone?: string;
}

interface ReceiptTicketProps {
  order: ReceiptOrder;
  settings: ReceiptSettings | null;
}

const computeTotal = (order: ReceiptOrder): number => {
  if (typeof order.totalAmount === "number") {
    return order.totalAmount;
  }
  return order.items.reduce(
    (sum, item) =>
      sum +
      itemLineTotal({
        modifiers: item.modifiers,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      }),
    0
  );
};

const formatSignedPrice = (cents: number): string => {
  const sign = cents >= 0 ? "+" : "-";
  return `${sign}$${formatPrice(Math.abs(cents))}`;
};

export function ReceiptTicket({ order, settings }: ReceiptTicketProps) {
  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;
  const total = computeTotal(order);
  // oxlint-disable-next-line typescript/prefer-nullish-coalescing -- a blank name also falls back
  const businessName = settings?.businessName?.trim() || "Comprobante interno";
  const address = settings?.address?.trim();
  const phone = settings?.phone?.trim();
  const footer = settings?.footer?.trim();

  return (
    <article className="receipt-ticket" data-testid="receipt-ticket">
      <header className="receipt-section receipt-center">
        <div className="receipt-business-name">{businessName}</div>
        {address ? <div>{address}</div> : null}
        {phone ? <div>{`Tel: ${phone}`}</div> : null}
      </header>

      <div className="receipt-divider" />

      <section className="receipt-section">
        <div className="receipt-row">
          <span>{tableLabel}</span>
          <span>{formatReceiptDateTime(order.createdAt)}</span>
        </div>
        <div>{`Mesera: ${order.waitress.name}`}</div>
        {order.cashier ? <div>{`Cajero: ${order.cashier.name}`}</div> : null}
        <div>{`Ticket: ${shortOrderId(order.id)}`}</div>
      </section>

      <div className="receipt-divider" />

      <section className="receipt-section">
        <ul className="receipt-items">
          {order.items.map((item) => {
            const lineTotal = itemLineTotal({
              modifiers: item.modifiers,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
            });
            return (
              <li className="receipt-item" key={item.id}>
                <div className="receipt-row">
                  <span>{`${item.quantity}x ${item.product.name}`}</span>
                  <span>{`$${formatPrice(lineTotal)}`}</span>
                </div>
                {item.modifiers.map((m) => (
                  <div
                    className="receipt-row receipt-modifier"
                    key={`${item.id}-${m.name}-${m.priceDelta}`}
                  >
                    <span>{m.name}</span>
                    <span>
                      {`${formatSignedPrice(m.priceDelta * item.quantity)} (incluido)`}
                    </span>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="receipt-divider" />

      <section className="receipt-section receipt-total">
        <div className="receipt-row receipt-total-row">
          <span>TOTAL</span>
          <span>{`$${formatPrice(total)}`}</span>
        </div>
        {order.paymentMethod ? (
          <div>{`Pago: ${paymentMethodLabel(order.paymentMethod)}`}</div>
        ) : null}
      </section>

      {footer ? (
        <>
          <div className="receipt-divider" />
          <footer className="receipt-section receipt-center receipt-footer">
            {footer}
          </footer>
        </>
      ) : null}
    </article>
  );
}
