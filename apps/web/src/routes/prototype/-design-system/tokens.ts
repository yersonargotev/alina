/**
 * PROTOTYPE — three candidate token sets for Alina's design system.
 * Each set overrides the shadcn variables the real components already read
 * (--background, --primary, ...) and adds the tokens the system is missing
 * today: brand, display font, control/surface radius, density, semantic
 * status colors, and motion.
 */

export type VariantKey = "A" | "B" | "C";

export type StatusKey = "pending" | "preparing" | "ready" | "delivered";

export interface DesignDirection {
  key: VariantKey;
  name: string;
  tagline: string;
  rationale: string[];
  scheme: "light" | "dark";
  /** [token, on-token, role]: rendered as swatches with WCAG contrast */
  palette: [string, string, string][];
  statusLabels: Record<StatusKey, string>;
  statusStyle: string;
  vars: Record<string, string>;
}

const STATUS_LABELS: Record<StatusKey, string> = {
  pending: "Pendiente",
  preparing: "Preparando",
  ready: "Listo",
  delivered: "Entregado",
};

const PALETTE: [string, string, string][] = [
  ["--background", "--foreground", "Fondo de la app"],
  ["--card", "--card-foreground", "Superficies (tarjetas, hojas)"],
  ["--primary", "--primary-foreground", "Acción principal"],
  ["--secondary", "--secondary-foreground", "Acción secundaria / chrome"],
  ["--accent", "--accent-foreground", "Selección / resaltado"],
  ["--muted", "--muted-foreground", "Texto secundario sobre muted"],
  ["--brand", "--brand-foreground", "Rosa de marca"],
  ["--destructive", "--destructive-foreground", "Destructivo"],
];

export const DIRECTIONS: Record<VariantKey, DesignDirection> = {
  A: {
    key: "A",
    name: "Delantal",
    tagline:
      "El rosa del delantal como superficie, la tinta del logo como acción.",
    rationale: [
      "El rosa pastel no pasa contraste como texto ni como botón con texto blanco, así que se usa como superficie (chrome, selección, chips).",
      "Las acciones principales van en tinta cacao casi negra: máxima legibilidad y se siente como el sello del logo.",
      "Serif itálica (Fraunces) para títulos, eco del logotipo manuscrito; DM Sans para operar.",
      "Formas redondas y sombras rosadas suaves: cálido, artesanal, de pastelería.",
    ],
    scheme: "light",
    palette: PALETTE,
    statusLabels: STATUS_LABELS,
    statusStyle: "Tono + fondo pastel, píldora redonda",
    vars: {
      "--background": "#FFF8FA",
      "--foreground": "#2A1F23",
      "--card": "#FFFFFF",
      "--card-foreground": "#2A1F23",
      "--popover": "#FFFFFF",
      "--popover-foreground": "#2A1F23",
      "--primary": "#2A1F23",
      "--primary-foreground": "#FFFFFF",
      "--secondary": "#F7CFDD",
      "--secondary-foreground": "#2A1F23",
      "--accent": "#FBE3EB",
      "--accent-foreground": "#2A1F23",
      "--muted": "#FBEDF2",
      "--muted-foreground": "#76596A",
      "--brand": "#B23A6B",
      "--brand-foreground": "#FFFFFF",
      "--brand-soft": "#F7CFDD",
      "--destructive": "#B42318",
      "--destructive-foreground": "#FFFFFF",
      "--border": "#F1D6E0",
      "--input": "#E9C3D2",
      "--ring": "#B23A6B",
      "--font-display": "'Fraunces', Georgia, serif",
      "--font-sans": "'DM Sans', system-ui, sans-serif",
      "--font-mono": "'JetBrains Mono', ui-monospace, monospace",
      "--radius": "1rem",
      "--radius-control": "999px",
      "--radius-surface": "20px",
      "--shadow-surface":
        "0 1px 2px rgba(178,58,107,0.06), 0 10px 30px -12px rgba(178,58,107,0.22)",
      "--control-h": "44px",
      "--control-text": "14px",
      "--press-scale": "0.97",
      "--dur-press": "160ms",
      "--dur-hover": "200ms",
      "--dur-enter": "260ms",
      "--dur-toast": "400ms",
      "--hold-duration": "1.6s",
      "--ease-out": "cubic-bezier(0.23, 1, 0.32, 1)",
      "--ease-in-out": "cubic-bezier(0.77, 0, 0.175, 1)",
      "--status-pending-fg": "#8A5300",
      "--status-pending-bg": "#FDF1DC",
      "--status-pending-border": "#F5D9A8",
      "--status-preparing-fg": "#2F4FA0",
      "--status-preparing-bg": "#E7EDFB",
      "--status-preparing-border": "#C5D3F5",
      "--status-ready-fg": "#1F6B46",
      "--status-ready-bg": "#E2F4EA",
      "--status-ready-border": "#B9E2CB",
      "--status-delivered-fg": "#8E2F58",
      "--status-delivered-bg": "#FBE3EB",
      "--status-delivered-border": "#F1BFD1",
    },
  },
  B: {
    key: "B",
    name: "Editorial",
    tagline:
      "Blanco y negro de imprenta; el rosa aparece solo donde importa, como un resaltador.",
    rationale: [
      "Casi todo es blanco y negro: alto contraste, se lee como la etiqueta 'Repostería Artesanal' del delantal.",
      "El rosa es un único acento (resaltador, indicador activo, foco). Escaso = reconocible.",
      "Los estados se distinguen por forma y relleno, no por color: contorno → rosa → negro → tachado. Funciona incluso en una impresora térmica.",
      "Instrument Serif para cifras y títulos grandes, Inter Tight para la interfaz, mono tabular para dinero.",
      "Esquinas casi rectas, líneas finas, sin sombras: densidad para caja y administración.",
    ],
    scheme: "light",
    palette: PALETTE,
    statusLabels: STATUS_LABELS,
    statusStyle: "Forma y relleno en lugar de color (monocromo + rosa)",
    vars: {
      "--background": "#FFFFFF",
      "--foreground": "#111111",
      "--card": "#FFFFFF",
      "--card-foreground": "#111111",
      "--popover": "#FFFFFF",
      "--popover-foreground": "#111111",
      "--primary": "#111111",
      "--primary-foreground": "#FFFFFF",
      "--secondary": "#F3F2EF",
      "--secondary-foreground": "#111111",
      "--accent": "#F9C9DA",
      "--accent-foreground": "#111111",
      "--muted": "#F3F2EF",
      "--muted-foreground": "#5F5F5B",
      "--brand": "#D6336C",
      "--brand-foreground": "#FFFFFF",
      "--brand-soft": "#F9C9DA",
      "--destructive": "#C01F1F",
      "--destructive-foreground": "#FFFFFF",
      "--border": "#E4E3DF",
      "--input": "#111111",
      "--ring": "#D6336C",
      "--font-display": "'Instrument Serif', Georgia, serif",
      "--font-sans": "'Inter Tight', system-ui, sans-serif",
      "--font-mono": "'JetBrains Mono', ui-monospace, monospace",
      "--radius": "0.125rem",
      "--radius-control": "2px",
      "--radius-surface": "0px",
      "--shadow-surface": "0 0 0 1px #111111",
      "--control-h": "36px",
      "--control-text": "13px",
      "--press-scale": "0.98",
      "--dur-press": "120ms",
      "--dur-hover": "150ms",
      "--dur-enter": "180ms",
      "--dur-toast": "300ms",
      "--hold-duration": "1.2s",
      "--ease-out": "cubic-bezier(0.23, 1, 0.32, 1)",
      "--ease-in-out": "cubic-bezier(0.77, 0, 0.175, 1)",
      "--status-pending-fg": "#111111",
      "--status-pending-bg": "#FFFFFF",
      "--status-pending-border": "#111111",
      "--status-preparing-fg": "#111111",
      "--status-preparing-bg": "#F9C9DA",
      "--status-preparing-border": "#F9C9DA",
      "--status-ready-fg": "#FFFFFF",
      "--status-ready-bg": "#111111",
      "--status-ready-border": "#111111",
      "--status-delivered-fg": "#5F5F5B",
      "--status-delivered-bg": "#F3F2EF",
      "--status-delivered-border": "#F3F2EF",
    },
  },
  C: {
    key: "C",
    name: "Noche rosa",
    tagline:
      "Oscuro primero, rosa intenso como luz de neón; hecho para la cocina y el turno largo.",
    rationale: [
      "Fondo negro cálido: menos brillo en tablets de cocina y caja durante horas, y el rosa se vuelve protagonista.",
      "El rosa sube de pastel a intenso para ser botón principal con texto oscuro (contraste AA alto).",
      "Estados saturados legibles a 2 metros: amarillo, azul, verde, lila sobre fondos teñidos.",
      "Bricolage Grotesque: geométrica, con carácter, cifras grandes; controles de 48 px para dedos con harina.",
      "Movimiento rápido y seco: se usa cientos de veces por turno.",
    ],
    scheme: "dark",
    palette: PALETTE,
    statusLabels: STATUS_LABELS,
    statusStyle: "Color saturado + fondo teñido, pensado para distancia",
    vars: {
      "--background": "#0F0B0D",
      "--foreground": "#FFF1F6",
      "--card": "#1B1418",
      "--card-foreground": "#FFF1F6",
      "--popover": "#241A1F",
      "--popover-foreground": "#FFF1F6",
      "--primary": "#FF5C9F",
      "--primary-foreground": "#1A0710",
      "--secondary": "#2B2026",
      "--secondary-foreground": "#FFF1F6",
      "--accent": "#3A2430",
      "--accent-foreground": "#FFD6E6",
      "--muted": "#221A1E",
      "--muted-foreground": "#BBA4AE",
      "--brand": "#FF5C9F",
      "--brand-foreground": "#1A0710",
      "--brand-soft": "#3A2430",
      "--destructive": "#FF6B5E",
      "--destructive-foreground": "#1F0705",
      "--border": "#34282E",
      "--input": "#3E3037",
      "--ring": "#FF5C9F",
      "--font-display": "'Bricolage Grotesque', system-ui, sans-serif",
      "--font-sans": "'Bricolage Grotesque', system-ui, sans-serif",
      "--font-mono": "'JetBrains Mono', ui-monospace, monospace",
      "--radius": "0.75rem",
      "--radius-control": "12px",
      "--radius-surface": "16px",
      "--shadow-surface":
        "inset 0 1px 0 rgba(255,255,255,0.05), 0 0 0 1px #34282E",
      "--control-h": "48px",
      "--control-text": "15px",
      "--press-scale": "0.96",
      "--dur-press": "100ms",
      "--dur-hover": "120ms",
      "--dur-enter": "200ms",
      "--dur-toast": "300ms",
      "--hold-duration": "1s",
      "--ease-out": "cubic-bezier(0.23, 1, 0.32, 1)",
      "--ease-in-out": "cubic-bezier(0.77, 0, 0.175, 1)",
      "--status-pending-fg": "#FFC94D",
      "--status-pending-bg": "#2E2412",
      "--status-pending-border": "#5A4419",
      "--status-preparing-fg": "#7CC0FF",
      "--status-preparing-bg": "#132233",
      "--status-preparing-border": "#21405E",
      "--status-ready-fg": "#52E6A6",
      "--status-ready-bg": "#0F2A1F",
      "--status-ready-border": "#1D5440",
      "--status-delivered-fg": "#C4A8FF",
      "--status-delivered-bg": "#221A33",
      "--status-delivered-border": "#3D2E5C",
    },
  },
};

const channel = (hex: string, start: number) => {
  const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string) =>
  0.2126 * channel(hex, 1) +
  0.7152 * channel(hex, 3) +
  0.0722 * channel(hex, 5);

/** WCAG 2 contrast ratio between two #RRGGBB colors */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
};

export const toCss = (direction: DesignDirection) =>
  `/* Alina design system — direction ${direction.key}: ${direction.name} */\n:root {\n${Object.entries(
    direction.vars
  )
    .map(([token, value]) => `  ${token}: ${value};`)
    .join("\n")}\n}`;
