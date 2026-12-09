import { brandRootCss } from "@/lib/utils";

/** The school's colour on :root, so dialogs and sheets (drawn outside the themed subtree) match the screen behind them. */
export function BrandSheet({ color }: { color?: string | null }) {
  const css = brandRootCss(color);
  return css ? <style>{css}</style> : null;
}
