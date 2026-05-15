const SHORT_ID_LENGTH = 8;

export const shortOrderId = (id: string): string =>
  id.slice(0, SHORT_ID_LENGTH).toUpperCase();

const pad2 = (n: number): string => n.toString().padStart(2, "0");

export const formatReceiptDateTime = (input: Date | string): string => {
  const date = typeof input === "string" ? new Date(input) : input;
  const day = pad2(date.getDate());
  const month = pad2(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  return `${day}/${month}/${year} ${hours}:${minutes}`;
};

const PAYMENT_LABELS: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
};

export const paymentMethodLabel = (
  method: string | null | undefined
): string => {
  if (!method) {
    return "—";
  }
  return (
    PAYMENT_LABELS[method] ?? method.charAt(0).toUpperCase() + method.slice(1)
  );
};

interface ItemLineInput {
  modifiers: { priceDelta: number }[];
  quantity: number;
  unitPrice: number;
}

export const itemLineTotal = ({
  modifiers,
  quantity,
  unitPrice,
}: ItemLineInput): number => {
  const modifierTotal = modifiers.reduce((sum, m) => sum + m.priceDelta, 0);
  return quantity * (unitPrice + modifierTotal);
};
