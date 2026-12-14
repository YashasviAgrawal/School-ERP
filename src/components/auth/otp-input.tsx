"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

/** Six large boxes, auto-advance, paste-friendly, SMS autofill (one-time-code). */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  length?: number;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const refs = React.useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");

  React.useEffect(() => {
    refs.current[0]?.focus();
  }, []);

  function set(next: string) {
    const clean = next.replace(/\D/g, "").slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
    return clean;
  }

  return (
    <div className="flex justify-between gap-2" role="group" aria-label="Verification code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={invalid || undefined}
          className={cn(
            "size-12 min-w-0 flex-1 rounded-xl border border-input bg-card text-center text-xl font-semibold tabular-nums shadow-soft outline-none transition-all focus:border-primary focus:ring-4 focus:ring-primary/15 sm:size-13",
            d && "border-primary/50",
            invalid && "border-danger ring-4 ring-danger/10 animate-shake",
          )}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "");
            if (!v) return;
            if (v.length > 1) {
              const clean = set(v);
              refs.current[Math.min(clean.length, length - 1)]?.focus();
              return;
            }
            const arr = digits.slice();
            arr[i] = v;
            set(arr.join(""));
            refs.current[i + 1]?.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace") {
              e.preventDefault();
              const arr = digits.slice();
              if (arr[i]) {
                arr[i] = "";
                onChange(arr.join("").slice(0, i) + arr.join("").slice(i));
              } else if (i > 0) {
                arr[i - 1] = "";
                onChange(arr.join(""));
                refs.current[i - 1]?.focus();
              }
            } else if (e.key === "ArrowLeft") refs.current[i - 1]?.focus();
            else if (e.key === "ArrowRight") refs.current[i + 1]?.focus();
          }}
          onPaste={(e) => {
            e.preventDefault();
            const clean = set(e.clipboardData.getData("text"));
            refs.current[Math.min(clean.length, length - 1)]?.focus();
          }}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}

export function PhoneField({
  value,
  onChange,
  disabled,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <div className="flex h-12 items-center overflow-hidden rounded-xl border border-input bg-card shadow-soft transition focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15">
      <span className="flex h-full items-center gap-1.5 border-r bg-muted/50 px-3 text-sm font-medium text-muted-foreground">
        🇮🇳 +91
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, "").slice(0, 10))}
        disabled={disabled}
        autoFocus={autoFocus}
        inputMode="numeric"
        autoComplete="tel-national"
        placeholder="98765 43210"
        aria-label="Mobile number"
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-base tracking-wide outline-none placeholder:text-muted-foreground/60"
      />
    </div>
  );
}

export function DevCodeHint({ code }: { code?: string }) {
  if (!code) return null;
  return (
    <div className="flex items-center justify-between rounded-xl border border-dashed border-warning/60 bg-warning-soft px-3 py-2 text-xs">
      <span className="text-muted-foreground">Development mode — SMS printed to server log</span>
      <span className="font-mono text-sm font-semibold tracking-widest">{code}</span>
    </div>
  );
}

export function ResendTimer({ onResend, seconds = 30 }: { onResend: () => void; seconds?: number }) {
  const [left, setLeft] = React.useState(seconds);
  React.useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return left > 0 ? (
    <span className="text-sm text-muted-foreground">Resend code in 0:{String(left).padStart(2, "0")}</span>
  ) : (
    <button
      type="button"
      className="text-sm font-medium text-primary hover:underline"
      onClick={() => {
        setLeft(seconds);
        onResend();
      }}
    >
      Resend code
    </button>
  );
}
