import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect } from "react";

interface PrototypeVariant {
  key: string;
  name: string;
}

interface PrototypeSwitcherProps {
  current: string;
  onChange: (key: string) => void;
  variants: PrototypeVariant[];
}

const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/**
 * PROTOTYPE ONLY. Floating bar that cycles `?variant=` on a prototype route.
 * Never rendered in production builds.
 */
export function PrototypeSwitcher({
  variants,
  current,
  onChange,
}: PrototypeSwitcherProps) {
  const index = Math.max(
    0,
    variants.findIndex((variant) => variant.key === current)
  );
  const step = (delta: number) => {
    const next = variants[(index + delta + variants.length) % variants.length];
    if (next) {
      onChange(next.key);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) {
        return;
      }
      if (event.key === "ArrowLeft") {
        step(-1);
      }
      if (event.key === "ArrowRight") {
        step(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!import.meta.env.DEV) {
    return null;
  }

  const active = variants[index];

  return (
    <div className="fixed bottom-16 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#1d4ed8] p-1 font-mono text-xs text-white shadow-[0_8px_30px_rgba(0,0,0,0.35)] ring-2 ring-white">
      <button
        aria-label="Variante anterior"
        className="grid size-8 place-items-center rounded-full hover:bg-white/15"
        onClick={() => step(-1)}
        type="button"
      >
        <ChevronLeft className="size-4" />
      </button>
      <span className="min-w-56 px-2 text-center">
        PROTOTYPE · {active?.key} ({active?.name})
      </span>
      <button
        aria-label="Variante siguiente"
        className="grid size-8 place-items-center rounded-full hover:bg-white/15"
        onClick={() => step(1)}
        type="button"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}
