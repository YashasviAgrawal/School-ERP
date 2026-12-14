/**
 * The design tokens of styles.css as plain hex values, for places that cannot
 * read CSS variables: the React Native app, e-mails and generated PDFs.
 * Worked out from the oklch values in styles.css; keep the two in step.
 */
export const colors = {
  light: {
    brand: "#524ce3",
    brandForeground: "#fcfcfc",
    background: "#f9fafc",
    foreground: "#12161f",
    card: "#ffffff",
    muted: "#f0f2f7",
    mutedForeground: "#5e636f",
    accent: "#edf0f8",
    accentForeground: "#1c2130",
    border: "#e0e3e8",
    input: "#d7dbe2",
    success: "#009a5c",
    successSoft: "#dcfbe9",
    danger: "#e23439",
    dangerSoft: "#ffeae9",
    warning: "#e78c08",
    warningSoft: "#fff3d0",
    info: "#0086d8",
    infoSoft: "#e1f5ff",
  },
  dark: {
    brand: "#524ce3",
    brandForeground: "#fcfcfc",
    background: "#0b0d14",
    foreground: "#edeef2",
    card: "#141720",
    muted: "#1e212a",
    mutedForeground: "#989fab",
    accent: "#222535",
    accentForeground: "#edeef2",
    border: "#2a2d38",
    input: "#343843",
    success: "#009a5c",
    successSoft: "#0a3723",
    danger: "#e23439",
    dangerSoft: "#4b1d1f",
    warning: "#e78c08",
    warningSoft: "#442e09",
    info: "#0086d8",
    infoSoft: "#0f304a",
  },
} as const;

export type ColorScheme = keyof typeof colors;
export type ColorToken = keyof (typeof colors)["light"];

export const radius = { sm: 9, md: 11, lg: 13, xl: 17, "2xl": 21, full: 999 } as const;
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
