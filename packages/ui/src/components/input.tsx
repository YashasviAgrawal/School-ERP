import * as React from "react";
import { cn } from "../lib/utils";

export const inputClass =
  "flex h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-[color,box-shadow,border-color] outline-none placeholder:text-muted-foreground/70 focus-visible:border-primary-ink focus-visible:ring-4 focus-visible:ring-primary-ink/15 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger aria-invalid:ring-danger/15 file:border-0 file:bg-transparent file:text-sm file:font-medium";

export function Input({ className, type = "text", ...props }: React.ComponentProps<"input">) {
  return <input type={type} className={cn(inputClass, className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(inputClass, "min-h-24 h-auto resize-y py-2.5 leading-relaxed", className)} {...props} />;
}

export function Select({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className="relative">
      <select
        className={cn(
          inputClass,
          "appearance-none pr-9 bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")] bg-[length:16px] bg-[right_0.7rem_center] bg-no-repeat",
          className,
        )}
        {...props}
      >
        {children}
      </select>
    </div>
  );
}

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("text-[13px] font-medium text-foreground/90 leading-none", className)} {...props} />;
}

const LABELLABLE = new Set<unknown>(["input", "textarea", "select"]);

/**
 * Label + control + hint/error. A single Input/Textarea/Select child is wired
 * to the label automatically (id, aria-invalid, aria-describedby).
 */
export function Field({
  label,
  hint,
  error,
  required,
  className,
  htmlFor,
  children,
}: {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  className?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  const autoId = React.useId();
  let controlId = htmlFor;
  let content = children;
  const messageId = `${autoId}-msg`;
  if (
    !htmlFor &&
    React.isValidElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string; "aria-required"?: boolean }>(children) &&
    LABELLABLE.has(children.type)
  ) {
    controlId = children.props.id ?? autoId;
    content = React.cloneElement(children, {
      id: controlId,
      "aria-invalid": error ? true : children.props["aria-invalid"],
      "aria-describedby": error || hint ? messageId : children.props["aria-describedby"],
      "aria-required": required || children.props["aria-required"],
    });
  }
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      {label && (
        <Label htmlFor={controlId}>
          {label}
          {required && (
            <span className="text-danger ml-0.5" aria-hidden>
              *
            </span>
          )}
        </Label>
      )}
      {content}
      {error ? (
        <p id={messageId} className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

LABELLABLE.add(Input);
LABELLABLE.add(Textarea);
LABELLABLE.add(Select);
