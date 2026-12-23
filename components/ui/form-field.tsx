import { type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

// ---------------------------------------------------------------------------
// Shared class builders
// ---------------------------------------------------------------------------

const labelBase = "block font-bold text-[var(--ink-muted)]";
const inputBase =
  "w-full rounded-md border border-[var(--line)] bg-[var(--panel-strong)] outline-none transition " +
  "focus:border-[var(--accent)]/60 focus:ring-1 focus:ring-[var(--accent)]/14 " +
  "disabled:opacity-50 disabled:cursor-not-allowed";

const sizeMap = {
  sm: { label: "text-[0.625rem] mb-0.5", input: "h-8 px-2.5 text-[0.75rem]" },
  md: { label: "text-[0.6875rem] mb-1",   input: "h-9 px-3   text-[0.8125rem]" },
  lg: { label: "text-[0.75rem] mb-1",   input: "h-10 px-3  text-[0.875rem]" },
} as const;

type Size = keyof typeof sizeMap;

/** The same look for a control FormField cannot draw, a box with a scan button. */
export const formFieldClasses = (size: Size = "sm") => ({
  label: `${labelBase} ${sizeMap[size].label}`,
  input: `${inputBase} ${sizeMap[size].input}`,
});

// ---------------------------------------------------------------------------
// FormField — text / number / email / tel / date inputs
// ---------------------------------------------------------------------------

export interface FormFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label: string;
  name: string;
  size?: Size;
  hint?: string;
  error?: string;
}

export function FormField({
  label,
  size = "sm",
  hint,
  error,
  className,
  ...props
}: FormFieldProps) {
  const s = sizeMap[size];
  return (
    <div>
      <label
        htmlFor={props.id ?? props.name}
        className={`${labelBase} ${s.label}`}
      >
        {label}
      </label>
      <input
        id={props.id ?? props.name}
        className={`${inputBase} ${s.input}${error ? " border-red-400/60" : ""}${className ? ` ${className}` : ""}`}
        {...props}
      />
      {hint && !error && (
        <p className="mt-0.5 text-[0.6875rem] text-[var(--ink-muted)]">{hint}</p>
      )}
      {error && (
        <p className="mt-0.5 text-[0.6875rem] text-red-500">{error}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// FormTextarea
// ---------------------------------------------------------------------------

export interface FormTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  name: string;
  size?: Size;
  hint?: string;
  error?: string;
}

export function FormTextarea({
  label,
  size = "sm",
  hint,
  error,
  className,
  rows = 3,
  ...props
}: FormTextareaProps) {
  const s = sizeMap[size];
  return (
    <div>
      <label
        htmlFor={props.id ?? props.name}
        className={`${labelBase} ${s.label}`}
      >
        {label}
      </label>
      <textarea
        id={props.id ?? props.name}
        rows={rows}
        className={`${inputBase} py-2 ${s.input.replace(/h-\S+\s?/, "")}${error ? " border-red-400/60" : ""}${className ? ` ${className}` : ""}`}
        {...props}
      />
      {hint && !error && (
        <p className="mt-0.5 text-[0.6875rem] text-[var(--ink-muted)]">{hint}</p>
      )}
      {error && (
        <p className="mt-0.5 text-[0.6875rem] text-red-500">{error}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// FormSelect
// ---------------------------------------------------------------------------

export interface FormSelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  label: string;
  name: string;
  size?: Size;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}

export function FormSelect({
  label,
  size = "sm",
  hint,
  error,
  className,
  children,
  ...props
}: FormSelectProps) {
  const s = sizeMap[size];
  return (
    <div>
      <label
        htmlFor={props.id ?? props.name}
        className={`${labelBase} ${s.label}`}
      >
        {label}
      </label>
      <select
        id={props.id ?? props.name}
        className={`${inputBase} ${s.input}${error ? " border-red-400/60" : ""}${className ? ` ${className}` : ""}`}
        {...props}
      >
        {children}
      </select>
      {hint && !error && (
        <p className="mt-0.5 text-[0.6875rem] text-[var(--ink-muted)]">{hint}</p>
      )}
      {error && (
        <p className="mt-0.5 text-[0.6875rem] text-red-500">{error}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// FormRow — two-column grid wrapper
// ---------------------------------------------------------------------------

export function FormRow({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>;
}

/**
 * A file picker that looks like the app's other buttons, not the browser's
 * plain "Choose files / No file chosen" (design review AA3i).
 */
export const FILE_INPUT_CLASS =
  "min-w-0 max-w-full text-sm text-[var(--ink-muted)] file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-[var(--line)] file:bg-[var(--panel-strong)] file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-[var(--ink)] hover:file:border-[var(--accent)]/50";
