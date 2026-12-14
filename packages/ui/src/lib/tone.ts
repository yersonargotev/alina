/**
 * Semantic status tones (docs/design-system.md#status). Each tone exposes the
 * utility classes for its three steps plus a solid dot, so callers never
 * reach for raw palette colors.
 */
export type Tone =
  | "brand"
  | "destructive"
  | "info"
  | "muted"
  | "success"
  | "warning";

export const TONE_CLASSES: Record<
  Tone,
  { dot: string; line: string; soft: string; text: string }
> = {
  brand: {
    dot: "bg-brand",
    line: "border-brand-line",
    soft: "bg-brand-soft",
    text: "text-brand",
  },
  destructive: {
    dot: "bg-destructive",
    line: "border-destructive/30",
    soft: "bg-destructive/10",
    text: "text-destructive",
  },
  info: {
    dot: "bg-info",
    line: "border-info-line",
    soft: "bg-info-soft",
    text: "text-info",
  },
  muted: {
    dot: "bg-muted-foreground",
    line: "border-border",
    soft: "bg-muted",
    text: "text-muted-foreground",
  },
  success: {
    dot: "bg-success",
    line: "border-success-line",
    soft: "bg-success-soft",
    text: "text-success",
  },
  warning: {
    dot: "bg-warning",
    line: "border-warning-line",
    soft: "bg-warning-soft",
    text: "text-warning",
  },
};
