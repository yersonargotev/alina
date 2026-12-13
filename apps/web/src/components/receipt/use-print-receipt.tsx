import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import type { ReceiptOrder, ReceiptSettings } from "./receipt-ticket";
import { ReceiptTicket } from "./receipt-ticket";

export interface PrintReceiptPayload {
  order: ReceiptOrder;
  settings: ReceiptSettings | null;
}

type PrintFn = (payload: PrintReceiptPayload) => void;

const ReceiptPrintContext = createContext<PrintFn | null>(null);

export const RECEIPT_PRINT_ROOT_ID = "__receipt-print-root";

interface ReceiptPrintProviderProps {
  children: ReactNode;
}

function printThenClear(clear: () => void) {
  try {
    window.print();
  } finally {
    clear();
  }
}

export function ReceiptPrintProvider({ children }: ReceiptPrintProviderProps) {
  const [payload, setPayload] = useState<PrintReceiptPayload | null>(null);

  const print = useCallback<PrintFn>((next) => {
    setPayload(next);
  }, []);

  useEffect(() => {
    if (payload === null) {
      return;
    }
    // Wait one frame so the DOM reflects the new receipt before opening the
    // browser print dialog. Then clear so the portal unmounts on next paint.
    const rafId = requestAnimationFrame(() => {
      printThenClear(() => setPayload(null));
    });
    return () => cancelAnimationFrame(rafId);
  }, [payload]);

  const portal =
    payload !== null && typeof document !== "undefined"
      ? createPortal(
          <div id={RECEIPT_PRINT_ROOT_ID}>
            <ReceiptTicket order={payload.order} settings={payload.settings} />
          </div>,
          document.body
        )
      : null;

  return (
    <ReceiptPrintContext.Provider value={print}>
      {children}
      {portal}
    </ReceiptPrintContext.Provider>
  );
}

export function usePrintReceipt(): PrintFn {
  const ctx = useContext(ReceiptPrintContext);
  if (ctx === null) {
    throw new Error("usePrintReceipt must be used within ReceiptPrintProvider");
  }
  return ctx;
}
