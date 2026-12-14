import { Button } from "@alina/ui/components/button";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

/**
 * The icon swap is pure CSS (`dark:`), so the server render and the first
 * client render agree no matter which theme next-themes restores.
 * Reduced motion keeps the crossfade and drops the scale and blur.
 */
const ICON =
  "absolute size-[18px] transition-[opacity,transform,filter] duration-200 ease-out motion-reduce:transition-opacity";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <Button
      aria-label="Cambiar tema"
      className="hover:bg-accent dark:hover:bg-accent relative"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      size="icon"
      variant="ghost"
    >
      <Sun
        aria-hidden="true"
        className={`${ICON} scale-100 opacity-100 blur-none dark:scale-50 dark:opacity-0 dark:blur-[2px]`}
      />
      <Moon
        aria-hidden="true"
        className={`${ICON} scale-50 opacity-0 blur-[2px] dark:scale-100 dark:opacity-100 dark:blur-none`}
      />
    </Button>
  );
}
