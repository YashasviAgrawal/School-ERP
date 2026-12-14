import { cn } from "@/lib/utils";

/** A percentage as a ring, with the grade in the middle. */
export function ScoreRing({ percent, grade, size = 88, className }: { percent: number | null; grade: string | null; size?: number; className?: string }) {
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent ?? 0));
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (p / 100) * c} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-xl font-semibold tracking-tight">{grade ?? "–"}</span>
        <span className="mt-1 text-[11px] opacity-80">{percent != null ? `${percent}%` : ""}</span>
      </div>
    </div>
  );
}
