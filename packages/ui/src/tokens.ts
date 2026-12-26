/**
 * The design tokens of styles.css (the School Growth Lab system) as plain
 * hex values, for places that cannot read CSS variables: the React Native
 * app, e-mails and generated PDFs. Keep the two in step.
 */
export const colors = {
  light: {
    // deep green: buttons, headings and links; the lime beside it is the one main action
    brand: "#14532d",
    brandForeground: "#ffffff",
    lime: "#9dd32a",
    limeStrong: "#aedd45",
    onLime: "#142400",
    limeSoft: "#d6f2a1",
    onLimeSoft: "#142400",
    limeSubtle: "#f5fbe6",
    background: "#f6f6f6",
    foreground: "#0a0a0a",
    card: "#ffffff",
    muted: "#f2f2f2",
    mutedForeground: "#6b6b6b",
    accent: "#f2f2f2",
    accentForeground: "#0a0a0a",
    border: "#e3e3e3",
    input: "#858585",
    success: "#14532d",
    successSoft: "#d6f2a1",
    danger: "#c2363e",
    dangerSoft: "#f9e0e1",
    dangerInk: "#a12a31",
    warning: "#f28a3e",
    warningSoft: "#fde7d6",
    warningInk: "#8a4209",
    info: "#6b6b6b",
    infoSoft: "#f2f2f2",
  },
  dark: {
    brand: "#9dd32a",
    brandForeground: "#142400",
    lime: "#9dd32a",
    limeStrong: "#aedd45",
    onLime: "#142400",
    limeSoft: "#22300f",
    onLimeSoft: "#d6f2a1",
    limeSubtle: "#161d0b",
    background: "#0a0a0a",
    foreground: "#f6f6f6",
    card: "#141414",
    muted: "#1c1c1c",
    mutedForeground: "#a3a3a3",
    accent: "#1c1c1c",
    accentForeground: "#f6f6f6",
    border: "#262626",
    input: "#6b6b6b",
    success: "#9dd32a",
    successSoft: "#22300f",
    danger: "#ff8a8f",
    dangerSoft: "#3a1416",
    dangerInk: "#ffb3b6",
    warning: "#f28a3e",
    warningSoft: "#3a2412",
    warningInk: "#f7b17e",
    info: "#a3a3a3",
    infoSoft: "#1c1c1c",
  },
} as const;

export type ColorScheme = keyof typeof colors;
export type ColorToken = keyof (typeof colors)["light"];

export const radius = { sm: 6, md: 12, lg: 14, xl: 20, "2xl": 20, full: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 32 } as const;

/** Status colours mean the same thing on every surface. */
export const statusTone = {
  present: "success",
  approved: "success",
  paid: "success",
  absent: "danger",
  rejected: "danger",
  overdue: "danger",
  late: "warning",
  pending: "warning",
  partial: "warning",
  leave: "info",
  info: "info",
} as const satisfies Record<string, "success" | "danger" | "warning" | "info">;

/** Readable text colour (near-white or near-black) for a hex background. */
export function readableOn(hex: string) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return "#ffffff";
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? "#111827" : "#ffffff";
}
